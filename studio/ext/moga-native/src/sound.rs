//! The composition's sound, played by the native stage (#1555) as the engine page played it (runtime/sound.ts): its
//! audio elements and its videos' own sound, trimmed, faded and at their gain (engine/src/mix.rs `Sound`), on the
//! stage's clock, through the listening volume.
//!
//! The samples are the stage server's: it decodes each file once into 48 kHz stereo floats and serves them by byte
//! range (`/sound?src=…`, ops/sound-conform.ts). A thread of its own (`fetcher`) reads them a window at a time, the few
//! seconds ahead of where the stage plays, and lets go of those behind, as runtime/sound-stream.ts does for the page;
//! the sound card's own thread mixes the windows it holds into each buffer it asks for. A window not in by its time
//! plays silence there rather than wait.
//!
//! The stage is the clock: each frame it draws while playing tells where the film is and when (`Speaker::at`). The
//! sound card's thread plays on from there by its own samples and moves to where the stage is only when the two have
//! come apart by more than [`SLIP`] (a seek, a play from elsewhere, a frame the stage dropped); exact playing that
//! falls behind the clock (#1534) mutes it until the stage catches up.

use std::collections::{HashMap, HashSet};
use std::sync::mpsc::{RecvTimeoutError, Sender, channel};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};
use cpal::{FromSample, OutputCallbackInfo, SizedSample};
use moga_gpu::mix::{CHANNELS, RATE, Sound};

/// Seconds a window of samples holds, and how far ahead of the stage windows are read.
const WINDOW: f64 = 2.0;
const AHEAD: f64 = 6.0;
/// How far the sound may come apart from the stage before it moves to where the stage is (seconds).
const SLIP: f64 = 0.04;
/// Frames a window holds.
const PER_WIN: usize = (WINDOW * RATE as f64) as usize;

/// What the stage says of its sound: what to play, and where the film is.
#[derive(Default)]
struct State {
    /// counts the loads, so a window read for one is never played for the next
    load: u64,
    /// the composition's sounds, each with its samples' address
    sounds: Vec<(Sound, String)>,
    playing: bool,
    /// exact playing is behind the clock
    muted: bool,
    /// the film's time at an instant: while playing, it runs on in real time from there
    film: f64,
    at: Option<Instant>,
    volume: f32,
}

impl State {
    /// Where the film is at `now`.
    fn film_at(&self, now: Instant) -> f64 {
        match (self.playing, self.at) {
            (true, Some(at)) => self.film + now.saturating_duration_since(at).as_secs_f64(),
            _ => self.film,
        }
    }
}

/// The samples read: each sound's length (None: it has no sound, or could not be read), and its windows.
#[derive(Default)]
struct Cache {
    load: u64,
    frames: HashMap<String, Option<usize>>,
    windows: HashMap<(String, usize), Arc<Vec<f32>>>,
}

struct Shared {
    state: Mutex<State>,
    cache: Mutex<Cache>,
}

/// The stage's sound: the sound card's stream and the thread reading samples, both ended when it drops.
pub struct Speaker {
    shared: Arc<Shared>,
    /// wakes the reading thread when the stage says something new; dropped, it ends the threads
    nudge: Sender<()>,
}

impl Speaker {
    /// The default output device's stream, or None where there is none (a machine with no sound card).
    pub fn new() -> Option<Self> {
        let shared = Arc::new(Shared {
            state: Mutex::new(State {
                volume: 1.0,
                ..State::default()
            }),
            cache: Mutex::new(Cache::default()),
        });
        let (nudge, nudged) = channel::<()>();
        let (ready, readied) = channel::<bool>();
        // the stream stays on the thread that made it (not every platform's stream may move between threads)
        let (stop, stopped) = channel::<()>();
        let played = shared.clone();
        std::thread::Builder::new()
            .name("moga-stage-sound".into())
            .spawn(move || {
                let stream = match open(played) {
                    Ok(stream) => stream,
                    Err(e) => {
                        log::info!("stage sound: no output: {e}");
                        let _ = ready.send(false);
                        return;
                    }
                };
                let _ = ready.send(true);
                // held until the speaker drops
                let _ = stopped.recv();
                drop(stream);
            })
            .ok()?;
        if !readied.recv().unwrap_or(false) {
            return None;
        }
        let read = shared.clone();
        std::thread::Builder::new()
            .name("moga-stage-sound-read".into())
            .spawn(move || {
                // ends the stream's thread when this one ends
                let _stop = stop;
                fetcher(&read, &nudged);
            })
            .ok()?;
        Some(Self { shared, nudge })
    }

    /// What plays: `sounds` (as the server's `/api/engine-source` lists them), their samples read from `origin`.
    pub fn sounds(&self, sounds: &[Sound], origin: &str) {
        let mut state = self.shared.state.lock().expect("sound state");
        state.load += 1;
        state.sounds = sounds
            .iter()
            .filter(|s| s.src.trim_start_matches('/').starts_with("media/"))
            .map(|s| {
                let src = s.src.trim_start_matches('/');
                (s.clone(), format!("{origin}/sound?src={}", encode(src)))
            })
            .collect();
        drop(state);
        let _ = self.nudge.send(());
    }

    /// Where the film is: `film` seconds at `at`, playing on from there or held, muted or not.
    pub fn at(&self, film: f64, at: Instant, playing: bool, muted: bool) {
        let mut state = self.shared.state.lock().expect("sound state");
        let moved = state.playing != playing || (state.film_at(at) - film).abs() > SLIP;
        state.film = film;
        state.at = Some(at);
        state.playing = playing;
        state.muted = muted;
        drop(state);
        if moved {
            let _ = self.nudge.send(());
        }
    }

    /// The listening volume (0 mutes; up to 1.5).
    pub fn volume(&self, volume: f32) {
        self.shared.state.lock().expect("sound state").volume = volume.max(0.0);
    }
}

/// The default output device's stream, mixing what `shared` holds.
fn open(shared: Arc<Shared>) -> Result<cpal::Stream, String> {
    let host = cpal::default_host();
    let device = host
        .default_output_device()
        .ok_or("no default output device")?;
    let supported = device.default_output_config().map_err(|e| e.to_string())?;
    let format = supported.sample_format();
    let config: cpal::StreamConfig = supported.into();
    let stream = match format {
        cpal::SampleFormat::F32 => build::<f32>(&device, &config, shared),
        cpal::SampleFormat::I16 => build::<i16>(&device, &config, shared),
        cpal::SampleFormat::U16 => build::<u16>(&device, &config, shared),
        cpal::SampleFormat::I32 => build::<i32>(&device, &config, shared),
        cpal::SampleFormat::F64 => build::<f64>(&device, &config, shared),
        other => return Err(format!("sample format {other} not played")),
    }?;
    stream.play().map_err(|e| e.to_string())?;
    Ok(stream)
}

fn build<T: SizedSample + FromSample<f32>>(
    device: &cpal::Device,
    config: &cpal::StreamConfig,
    shared: Arc<Shared>,
) -> Result<cpal::Stream, String> {
    let channels = config.channels as usize;
    let mut mixer = Mixer::new(config.sample_rate as f64);
    let mut buf: Vec<f32> = vec![];
    device
        .build_output_stream(
            *config,
            move |data: &mut [T], info: &OutputCallbackInfo| {
                let frames = data.len() / channels.max(1);
                let ts = info.timestamp();
                let latency = ts.playback.duration_since(ts.callback);
                buf.clear();
                buf.resize(frames * CHANNELS, 0.0);
                mixer.fill(&shared, Instant::now() + latency, &mut buf);
                for (out, lr) in data.chunks_mut(channels.max(1)).zip(buf.chunks(CHANNELS)) {
                    match out.len() {
                        1 => out[0] = T::from_sample((lr[0] + lr[1]) * 0.5),
                        _ => {
                            out[0] = T::from_sample(lr[0]);
                            out[1] = T::from_sample(lr[1]);
                            for o in &mut out[2..] {
                                *o = T::EQUILIBRIUM;
                            }
                        }
                    }
                }
            },
            |e| log::warn!("stage sound: {e}"),
            None,
        )
        .map_err(|e| e.to_string())
}

/// The sound card's side: where in the film the next sample it plays is, at the card's own rate.
struct Mixer {
    rate: f64,
    /// the film's time of the next sample, None while nothing plays
    pos: Option<f64>,
    load: u64,
}

impl Mixer {
    fn new(rate: f64) -> Self {
        Self {
            rate: rate.max(1.0),
            pos: None,
            load: 0,
        }
    }

    /// `out` (stereo, interleaved, at the card's rate) mixed for the buffer the card plays from `heard` on; silence
    /// when nothing plays, or when the state or the samples are busy elsewhere for the moment.
    fn fill(&mut self, shared: &Shared, heard: Instant, out: &mut [f32]) {
        let Ok(state) = shared.state.try_lock() else {
            self.pos = None;
            return;
        };
        if !state.playing || state.muted || state.sounds.is_empty() || state.volume == 0.0 {
            self.pos = None;
            return;
        }
        let film = state.film_at(heard);
        let pos = match self.pos {
            Some(pos) if self.load == state.load && (pos - film).abs() <= SLIP => pos,
            _ => film,
        };
        self.load = state.load;
        let frames = out.len() / CHANNELS;
        self.pos = Some(pos + frames as f64 / self.rate);
        let Ok(cache) = shared.cache.try_lock() else {
            return;
        };
        if cache.load != state.load {
            return;
        }
        let volume = state.volume;
        for (s, url) in &state.sounds {
            let Some(Some(have)) = cache.frames.get(url) else {
                continue;
            };
            mix_one(s, *have, pos, self.rate, out, volume, |win| {
                cache.windows.get(&(url.clone(), win)).map(|w| w.as_slice())
            });
        }
    }
}

/// One sound added into `out` (stereo at `rate`, its first sample at the film's `from`): its file's samples (48 kHz,
/// `have` frames) read linearly between frames, by window, at its gain and fade. Frames whose window is not read yet
/// add nothing.
fn mix_one<'a>(
    s: &Sound,
    have: usize,
    from: f64,
    rate: f64,
    out: &mut [f32],
    volume: f32,
    window: impl Fn(usize) -> Option<&'a [f32]>,
) {
    let dur = s.dur.unwrap_or(f64::INFINITY);
    let len = (have as f64 / RATE as f64 - s.skip).max(0.0).min(dur);
    let mut held: Option<(usize, Option<&[f32]>)> = None;
    let mut sample = |frame: usize, ch: usize| -> f32 {
        let win = frame / PER_WIN;
        let w = match held {
            Some((k, w)) if k == win => w,
            _ => {
                let w = window(win);
                held = Some((win, w));
                w
            }
        };
        w.and_then(|w| w.get((frame % PER_WIN) * CHANNELS + ch).copied())
            .unwrap_or(0.0)
    };
    for (n, lr) in out.chunks_mut(CHANNELS).enumerate() {
        // seconds since the sound began
        let t = from + n as f64 / rate - s.at;
        if t < 0.0 || t >= len {
            continue;
        }
        let x = (s.skip + t) * RATE as f64;
        let i = x.floor() as usize;
        if i + 1 >= have {
            continue;
        }
        let f = (x - i as f64) as f32;
        let g = (s.level(t) * s.fade(t, dur)) as f32 * volume;
        for (ch, o) in lr.iter_mut().enumerate() {
            let (a, b) = (sample(i, ch), sample(i + 1, ch));
            *o += (a + (b - a) * f) * g;
        }
    }
}

/// The windows of `s` the film's stretch [from, to) plays, when its file has `have` frames.
fn windows_of(s: &Sound, have: usize, from: f64, to: f64) -> std::ops::Range<usize> {
    let dur = s.dur.unwrap_or(f64::INFINITY);
    let len = (have as f64 / RATE as f64 - s.skip).max(0.0).min(dur);
    let (a, b) = ((from - s.at).max(0.0), (to - s.at).min(len));
    if b <= a {
        return 0..0;
    }
    let first = ((s.skip + a) * RATE as f64) as usize / PER_WIN;
    let last = (((s.skip + b) * RATE as f64) as usize + 1).min(have.saturating_sub(1)) / PER_WIN;
    first..last + 1
}

/// The reading thread: the windows from a little behind the stage to [`AHEAD`] seconds on, read when the stage says
/// something new and every so often while it plays; those outside let go.
fn fetcher(shared: &Shared, nudged: &std::sync::mpsc::Receiver<()>) {
    loop {
        let (load, sounds, film) = {
            let state = shared.state.lock().expect("sound state");
            (
                state.load,
                state.sounds.clone(),
                state.film_at(Instant::now()),
            )
        };
        {
            let mut cache = shared.cache.lock().expect("sound cache");
            if cache.load != load {
                cache.load = load;
                cache.windows.clear();
            }
        }
        let mut wanted: HashSet<(String, usize)> = HashSet::new();
        for (s, url) in &sounds {
            let known = shared
                .cache
                .lock()
                .expect("sound cache")
                .frames
                .get(url)
                .copied();
            let have = match known {
                Some(have) => have,
                None => {
                    let have = frames_of(url);
                    shared
                        .cache
                        .lock()
                        .expect("sound cache")
                        .frames
                        .insert(url.clone(), have);
                    have
                }
            };
            let Some(have) = have else { continue };
            for win in windows_of(s, have, film - 0.5, film + AHEAD) {
                wanted.insert((url.clone(), win));
            }
        }
        // nearest first, so what plays next comes in first
        let mut missing: Vec<(String, usize)> = {
            let cache = shared.cache.lock().expect("sound cache");
            wanted
                .iter()
                .filter(|k| !cache.windows.contains_key(*k))
                .cloned()
                .collect()
        };
        missing.sort_by_key(|(_, win)| *win);
        for (url, win) in missing {
            if shared.state.lock().expect("sound state").load != load {
                break;
            }
            match read_window(&url, win) {
                Ok(samples) => {
                    let mut cache = shared.cache.lock().expect("sound cache");
                    if cache.load == load {
                        cache.windows.insert((url, win), Arc::new(samples));
                    }
                }
                Err(e) => log::warn!("stage sound: {url}: {e}"),
            }
        }
        shared
            .cache
            .lock()
            .expect("sound cache")
            .windows
            .retain(|k, _| wanted.contains(k));
        match nudged.recv_timeout(Duration::from_millis(500)) {
            Ok(()) | Err(RecvTimeoutError::Timeout) => {}
            Err(RecvTimeoutError::Disconnected) => return,
        }
        // the nudges that came meanwhile are one
        while nudged.try_recv().is_ok() {}
    }
}

/// How many frames the sound at `url` has: None when it has no sound (a video with none) or cannot be read.
fn frames_of(url: &str) -> Option<usize> {
    #[derive(serde::Deserialize)]
    struct Meta {
        frames: usize,
        rate: u32,
        channels: usize,
    }
    let meta: Meta = ureq::get(&format!("{url}&meta"))
        .call()
        .ok()?
        .body_mut()
        .read_json()
        .ok()?;
    // the server conforms every sound to the mix's rate and channels (ops/sound-conform.ts)
    (meta.frames > 0 && meta.rate == RATE && meta.channels == CHANNELS).then_some(meta.frames)
}

/// Window `win` of the sound at `url`: its frames, interleaved stereo floats.
fn read_window(url: &str, win: usize) -> Result<Vec<f32>, String> {
    let bytes = PER_WIN * CHANNELS * 4;
    let from = win * bytes;
    let got = ureq::get(url)
        .header("Range", &format!("bytes={from}-{}", from + bytes - 1))
        .call()
        .map_err(|e| e.to_string())?
        .body_mut()
        .with_config()
        .limit(bytes as u64 + 1)
        .read_to_vec()
        .map_err(|e| e.to_string())?;
    Ok(got
        .as_chunks::<4>()
        .0
        .iter()
        .map(|b| f32::from_le_bytes(*b))
        .collect())
}

/// `text` as a URL's query value.
fn encode(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    for b in text.bytes() {
        match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' | b'/' => {
                out.push(b as char)
            }
            _ => out.push_str(&format!("%{b:02X}")),
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sound(at: f64, skip: f64, dur: Option<f64>) -> Sound {
        Sound {
            src: "media/a.wav".into(),
            at,
            skip,
            dur,
            ..Default::default()
        }
    }

    /// The mix of one sound by window matches engine/src/mix.rs's whole-file mix at the same rate.
    #[test]
    fn a_sound_mixed_by_window_is_the_export_mix() {
        let have = PER_WIN * 2 + 1000;
        let pcm: Vec<f32> = (0..have * CHANNELS)
            .map(|i| ((i / 2) % 97) as f32 / 97.0)
            .collect();
        let mut s = sound(0.5, 0.25, Some(3.0));
        s.fade_in = Some(0.5);
        s.gain = vec![(0.0, 0.2), (2.0, 1.0)];
        let from = 1.8;
        let len = 1.0;
        let whole = moga_gpu::mix::mix(std::slice::from_ref(&s), |_| Some(&pcm), from, len)
            .expect("mixes")
            .expect("plays");
        let mut out = vec![0f32; whole.len()];
        mix_one(&s, have, from, RATE as f64, &mut out, 1.0, |win| {
            let a = win * PER_WIN * CHANNELS;
            pcm.get(a..(a + PER_WIN * CHANNELS).min(pcm.len()))
        });
        let worst = whole
            .iter()
            .zip(&out)
            .map(|(a, b)| (a - b).abs())
            .fold(0f32, f32::max);
        assert!(worst < 1e-4, "worst {worst}");
    }

    /// A window not read yet plays silence, and the rest of the buffer still plays.
    #[test]
    fn a_window_not_read_plays_silence() {
        let have = PER_WIN * 2;
        let s = sound(0.0, 0.0, None);
        let mut out = vec![0f32; 2000 * CHANNELS];
        // the buffer crosses from window 0 (missing) into window 1 (all ones)
        let ones = vec![1f32; PER_WIN * CHANNELS];
        mix_one(
            &s,
            have,
            WINDOW - 1000.0 / RATE as f64,
            RATE as f64,
            &mut out,
            1.0,
            |win| (win == 1).then_some(ones.as_slice()),
        );
        assert_eq!(out[0], 0.0);
        assert_eq!(out[1500 * CHANNELS], 1.0);
    }

    /// The windows read are the ones the stretch plays, and none before the sound starts or after it ends.
    #[test]
    fn the_windows_read_are_the_ones_the_stretch_plays() {
        let have = PER_WIN * 5;
        let s = sound(10.0, 1.0, Some(4.0));
        assert_eq!(windows_of(&s, have, 0.0, 9.0), 0..0);
        assert_eq!(windows_of(&s, have, 9.5, 16.0), 0..3);
        assert_eq!(windows_of(&s, have, 13.0, 14.5), 2..3);
        assert_eq!(windows_of(&s, have, 14.0, 20.0), 0..0);
    }

    /// The sound card's buffers, asked at its own pace, play the film from where the stage says it is: a sound placed
    /// at 1 s is silent for the first tenth of a second of a play from 0.9 s, then heard at its volume and the
    /// listening volume; held still when the stage pauses or falls behind, and moved when the stage jumps.
    #[test]
    fn the_card_plays_the_film_from_where_the_stage_is() {
        let url = "http://s/sound?src=media/a.wav".to_string();
        let mut s = sound(1.0, 0.0, None);
        s.volume = Some(0.5);
        let start = Instant::now();
        let shared = Shared {
            state: Mutex::new(State {
                load: 1,
                sounds: vec![(s, url.clone())],
                playing: true,
                film: 0.9,
                at: Some(start),
                volume: 0.8,
                ..State::default()
            }),
            cache: Mutex::new(Cache {
                load: 1,
                frames: HashMap::from([(url.clone(), Some(PER_WIN))]),
                windows: HashMap::from([(
                    (url.clone(), 0),
                    Arc::new(vec![1f32; PER_WIN * CHANNELS]),
                )]),
            }),
        };
        let mut mixer = Mixer::new(RATE as f64);
        let buffer = 480; // 10 ms
        let mut heard = vec![];
        for k in 0..20 {
            let mut out = vec![0f32; buffer * CHANNELS];
            mixer.fill(&shared, start + Duration::from_millis(10 * k), &mut out);
            heard.push(out[0]);
        }
        assert!(heard[..10].iter().all(|v| *v == 0.0), "{heard:?}");
        assert!(
            heard[11..].iter().all(|v| (*v - 0.4).abs() < 1e-6),
            "{heard:?}"
        );
        // a pause holds it silent
        shared.state.lock().unwrap().playing = false;
        let mut out = vec![0f32; buffer * CHANNELS];
        mixer.fill(&shared, start + Duration::from_millis(200), &mut out);
        assert!(out.iter().all(|v| *v == 0.0));
        // a play from 0.5 s, before the sound: silent again, though the card was past 1 s
        {
            let mut state = shared.state.lock().unwrap();
            state.playing = true;
            state.film = 0.5;
            state.at = Some(start + Duration::from_millis(300));
        }
        let mut out = vec![0f32; buffer * CHANNELS];
        mixer.fill(&shared, start + Duration::from_millis(300), &mut out);
        assert!(out.iter().all(|v| *v == 0.0));
    }

    #[test]
    fn a_path_is_encoded_as_a_query_value() {
        assert_eq!(encode("media/a b&c.wav"), "media/a%20b%26c.wav");
    }
}
