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
//! Playing in real time with sound, the sound card is the clock (#2227): the card plays on by its own samples from
//! where a play or a seek put it, and says which film time leaves the speakers when ([`Speaker::heard`], smoothed
//! by [`CardClock`]); the stage shows the frame due then and tells the speaker where it is, which is where the card
//! already is, so the sound is never moved while it plays. Exact playing (#1534) is paced by its frames instead: the
//! stage is the clock, each frame it draws tells where the film is and when (`Speaker::at`), and the card moves to
//! where the stage is only when the two have come apart by more than [`SLIP`]; falling behind the clock mutes it
//! until the stage catches up. Each such move while playing on is counted ([`Speaker::corrections`]).
//!
//! A sound at another speed is read along its time map as the export reads it (engine/src/mix.rs `Stretch`: its
//! pitch kept, or moved with its speed; silent where it holds a frame), each sound keeping the grains it laid last, so
//! playing on lays each grain once.
//!
//! A sound's own effects (engine/src/effects.rs `Chain`) run on its frames at [`RATE`] before its gain, as the export
//! runs them, each sound keeping its chain while it plays on; where playing jumps, a chain starts again a second
//! (`Chain::preroll`) before, so a filter's ring and a compressor's release are as the whole mix has them.

use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::mpsc::{RecvTimeoutError, Sender, channel};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};
use cpal::{FromSample, OutputCallbackInfo, SizedSample};
use moga_gpu::effects::Chain;
use moga_gpu::loudness::{LOOKAHEAD, Limiter, RELEASE};
use moga_gpu::mix::{CHANNELS, RATE, Sound, Stretch};
use moga_gpu::sounds::Master;

/// Seconds a window of samples holds, and how far ahead of the stage windows are read.
const WINDOW: f64 = 2.0;
const AHEAD: f64 = 6.0;
/// How far the sound may come apart from the stage before it moves to where the stage is (seconds).
const SLIP: f64 = 0.04;
/// Frames between the points a sound's gain is worked out at, joined by straight lines.
const GAIN_STEP: usize = 32;
/// How many windows are read at once (and sounds first opened, which the server decodes then).
const READERS: usize = 6;
/// Frames a window holds.
const PER_WIN: usize = (WINDOW * RATE as f64) as usize;

/// What the stage says of its sound: what to play, and where the film is.
#[derive(Default)]
struct State {
    /// counts the loads, so a window read for one is never played for the next
    load: u64,
    /// the composition's sounds
    sounds: Vec<Voice>,
    /// what is done to their mix as a whole: its gain, then its true-peak limiter (moga_gpu::loudness::master)
    master: Master,
    playing: bool,
    /// exact playing is behind the clock
    muted: bool,
    /// the film's time at an instant: while playing, it runs on in real time from there
    film: f64,
    at: Option<Instant>,
    volume: f32,
    /// counts the moves (a play, a pause, a seek, playing jumping): the card goes to where the film is at once, and
    /// its clock read before is not the film's any more
    moves: u64,
    /// where the film was when playing last moved: nothing before it is heard
    start: f64,
}

impl State {
    /// Where the film is at `now`: before `at` too, on the way to it (a play starts where its first frame is shown,
    /// which the card may reach first).
    fn film_at(&self, now: Instant) -> f64 {
        match (self.playing, self.at) {
            (true, Some(at)) => self.film + signed_secs(now, at),
            _ => self.film,
        }
    }
}

/// `to - from` in seconds, below zero when `to` is earlier.
fn signed_secs(to: Instant, from: Instant) -> f64 {
    if to >= from {
        to.duration_since(from).as_secs_f64()
    } else {
        -from.duration_since(to).as_secs_f64()
    }
}

/// The sound card's clock (#2227): the film's time of the sample that leaves the speakers at an instant, as the card
/// plays it. The card counts its samples exactly, but each buffer's instant is read off the system's clock when the
/// card asks for it, which jitters by a callback's lateness; a frame chosen by that time would judder at a film
/// frame's edge. So each buffer moves the clock only a share ([`CardClock::FOLLOW`]) of the way to where its samples
/// say it is: the jitter averages out, and the card's drift against the system's clock (parts per million) is
/// followed within microseconds.
#[derive(Clone, Copy, Debug, PartialEq)]
struct CardClock {
    /// an instant, and the film's time heard then
    at: Instant,
    film: f64,
    /// the move it counts from ([`State::moves`])
    moves: u64,
}

impl CardClock {
    /// The share of the way to its samples' time each buffer moves the clock.
    const FOLLOW: f64 = 1.0 / 16.0;
    /// Further from its samples than this, the clock is set to them: the card skipped or started again.
    const LOST: f64 = 0.02;
    /// Heard nothing from the card for this long, the clock is not trusted: the device stopped or went.
    const STALE: Duration = Duration::from_millis(250);

    /// The clock after a buffer whose first sample, at the film's `film`, leaves the speakers at `at`.
    fn heard(last: Option<Self>, at: Instant, film: f64, moves: u64) -> Self {
        let film = match last {
            Some(last) if last.moves == moves => {
                let expected = last.film_at(at);
                let off = film - expected;
                if off.abs() > Self::LOST {
                    film
                } else {
                    expected + off * Self::FOLLOW
                }
            }
            _ => film,
        };
        Self { at, film, moves }
    }

    /// The film's time heard at `at`.
    fn film_at(&self, at: Instant) -> f64 {
        self.film + signed_secs(at, self.at)
    }
}

/// One sound of the composition, with its samples' address and the file it reads: the first voice with the same
/// address, so a file several sounds play is read once.
#[derive(Clone)]
struct Voice {
    sound: Sound,
    url: String,
    file: usize,
}

/// The samples read: each sound's length (None: it has no sound, or could not be read), and its windows.
#[derive(Default)]
struct Cache {
    load: u64,
    frames: HashMap<String, Option<usize>>,
    /// by the file (`Voice::file`) and the window: no address is copied to find one on the sound card's thread
    windows: HashMap<(usize, usize), Arc<Vec<f32>>>,
    /// sounds the server plays as recorded while it takes their noise out (ops/denoise-job.ts), with when it was last
    /// asked: once it says they are done, their windows are read again
    making: HashMap<String, Instant>,
}

struct Shared {
    state: Mutex<State>,
    cache: Mutex<Cache>,
    /// no output device could be opened: nothing plays
    silent: AtomicBool,
    /// the card's clock while it plays the film ([`Speaker::heard`])
    clock: Mutex<Option<CardClock>>,
    /// times the card was moved to where the stage is while playing on (no seek, play or pause asked it)
    corrections: AtomicU64,
}

/// The stage's sound: the sound card's stream and the thread reading samples, both ended when it drops.
pub struct Speaker {
    shared: Arc<Shared>,
    /// wakes the reading thread when the stage says something new; dropped, it ends the threads
    nudge: Sender<()>,
}

impl Speaker {
    /// The default output device's stream. The device opens on the stream's own thread and is not waited for (it takes
    /// tens of milliseconds, and the stage draws on the thread that calls this): it plays from where the film is once
    /// open, and [`silent`](Self::silent) says when there is none (a machine with no sound card).
    pub fn new() -> Option<Self> {
        let shared = Arc::new(Shared {
            state: Mutex::new(State {
                volume: 1.0,
                ..State::default()
            }),
            cache: Mutex::new(Cache::default()),
            silent: AtomicBool::new(false),
            clock: Mutex::new(None),
            corrections: AtomicU64::new(0),
        });
        let (nudge, nudged) = channel::<()>();
        // the stream stays on the thread that made it (not every platform's stream may move between threads)
        let (stop, stopped) = channel::<()>();
        let played = shared.clone();
        std::thread::Builder::new()
            .name("moga-stage-sound".into())
            .spawn(move || {
                let stream = match open(played.clone()) {
                    Ok(stream) => stream,
                    Err(e) => {
                        log::info!("stage sound: no output: {e}");
                        played.silent.store(true, Ordering::Relaxed);
                        return;
                    }
                };
                // held until the speaker drops
                let _ = stopped.recv();
                drop(stream);
            })
            .ok()?;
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

    /// Whether no output device could be opened (false while it opens).
    pub fn silent(&self) -> bool {
        self.shared.silent.load(Ordering::Relaxed)
    }

    /// What plays: `sounds` (as the server's `/api/engine-source` lists them), their samples read from `origin`.
    pub fn sounds(&self, sounds: &[Sound], master: &Master, origin: &str) {
        let mut state = self.shared.state.lock().expect("sound state");
        state.load += 1;
        state.sounds = voices(sounds, origin);
        state.master = master.clone();
        drop(state);
        let _ = self.nudge.send(());
    }

    /// Where the film is: `film` seconds at `at`, playing on from there or held, muted or not. A play, a pause or a
    /// film more than [`SLIP`] from where it ran on to is a move: the card goes there at once.
    pub fn at(&self, film: f64, at: Instant, playing: bool, muted: bool) {
        let mut state = self.shared.state.lock().expect("sound state");
        let moved = state.playing != playing || (state.film_at(at) - film).abs() > SLIP;
        state.film = film;
        state.at = Some(at);
        state.playing = playing;
        state.muted = muted;
        if moved {
            state.moves += 1;
            state.start = film;
        }
        drop(state);
        if moved {
            let _ = self.nudge.send(());
        }
    }

    /// The film's time leaving the speakers at `at`, by the sound card's clock: while the card plays the film from
    /// where it was last moved to, unmuted. None until its first buffer since, and when it has not asked for one
    /// lately.
    pub fn heard(&self, at: Instant) -> Option<f64> {
        heard(&self.shared, at, Instant::now())
    }

    /// Times the card was moved to where the stage is while playing on, since it was made: none while the card is
    /// the clock.
    pub fn corrections(&self) -> u64 {
        self.shared.corrections.load(Ordering::Relaxed)
    }

    /// The listening volume (0 mutes; up to 1.5).
    pub fn volume(&self, volume: f32) {
        self.shared.state.lock().expect("sound state").volume = volume.max(0.0);
    }
}

/// [`Speaker::heard`] at `now`.
fn heard(shared: &Shared, at: Instant, now: Instant) -> Option<f64> {
    let moves = {
        let state = shared.state.lock().expect("sound state");
        if !state.playing || state.muted || state.sounds.is_empty() {
            return None;
        }
        state.moves
    };
    let clock = (*shared.clock.lock().expect("sound clock"))?;
    (clock.moves == moves && now.saturating_duration_since(clock.at) < CardClock::STALE)
        .then(|| clock.film_at(at))
}

/// The voices of `sounds` (those the stage server reads: under media/, or a linked video's by its absolute path), their
/// samples read from `origin`.
fn voices(sounds: &[Sound], origin: &str) -> Vec<Voice> {
    let mut out: Vec<Voice> = vec![];
    for s in sounds {
        let inside = s.src.trim_start_matches('/');
        let src = if inside.starts_with("media/") {
            inside
        } else if std::path::Path::new(&s.src).is_absolute() {
            &s.src
        } else {
            continue;
        };
        // a <Denoise> first in it: the server takes its noise out of the whole file once (ops/denoise.ts)
        let url = match moga_gpu::effects::denoise_param(&s.effects) {
            Some(d) => format!("{origin}/sound?src={}&denoise={}", encode(src), encode(&d)),
            None => format!("{origin}/sound?src={}", encode(src)),
        };
        let file = out.iter().position(|v| v.url == url).unwrap_or(out.len());
        out.push(Voice {
            sound: s.clone(),
            url,
            file,
        });
    }
    out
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
    /// buffers played silent because the reading thread held the state or the samples at that moment
    busy: usize,
    /// the move of the film's the card last played from ([`State::moves`])
    moves: u64,
    /// the card's clock as it last told it
    clock: Option<CardClock>,
    /// each sound's grains, by its place in the load's sounds (engine/src/mix.rs `Stretch`)
    stretches: Vec<Stretch>,
    /// each sound's effects running, by its place in the load's sounds
    effects: Vec<Fx>,
    /// the master's limiter, as the export's (engine/src/loudness.rs `Limiter`): started again where playing jumps
    limiter: Option<Limiter>,
}

impl Mixer {
    fn new(rate: f64) -> Self {
        Self {
            rate: rate.max(1.0),
            pos: None,
            load: 0,
            busy: 0,
            moves: 0,
            clock: None,
            stretches: Vec::new(),
            effects: Vec::new(),
            limiter: None,
        }
    }

    /// `out` (stereo, interleaved, at the card's rate) mixed for the buffer the card plays from `heard` on; silence
    /// when nothing plays, or when the state or the samples are busy elsewhere for the moment.
    fn fill(&mut self, shared: &Shared, heard: Instant, out: &mut [f32]) {
        let frames = out.len() / CHANNELS;
        let Ok(state) = shared.state.try_lock() else {
            // silent for this buffer, its time played on: the card keeps its place, and its clock
            self.pos = self.pos.map(|pos| pos + frames as f64 / self.rate);
            self.busy += 1;
            return;
        };
        if !state.playing || state.muted || state.sounds.is_empty() {
            self.pos = None;
            self.clock = None;
            return;
        }
        let film = state.film_at(heard);
        let pos = match self.pos {
            Some(pos)
                if self.load == state.load
                    && self.moves == state.moves
                    && (pos - film).abs() <= SLIP =>
            {
                pos
            }
            pos => {
                // a move nobody asked for: the stage and the card came apart while playing on
                if pos.is_some() && self.load == state.load && self.moves == state.moves {
                    shared.corrections.fetch_add(1, Ordering::Relaxed);
                }
                self.limiter = None;
                film
            }
        };
        if self.load != state.load || self.stretches.len() != state.sounds.len() {
            self.stretches = state.sounds.iter().map(|_| Stretch::default()).collect();
            self.effects = state.sounds.iter().map(|v| Fx::new(&v.sound)).collect();
        }
        self.load = state.load;
        self.moves = state.moves;
        self.pos = Some(pos + frames as f64 / self.rate);
        // the card's clock goes on at the listening volume 0 too: playing does not change clocks with it
        let clock = CardClock::heard(self.clock, heard, pos, state.moves);
        self.clock = Some(clock);
        if let Ok(mut told) = shared.clock.try_lock() {
            *told = Some(clock);
        }
        if state.volume == 0.0 {
            return;
        }
        let Ok(cache) = shared.cache.try_lock() else {
            self.busy += 1;
            return;
        };
        if cache.load != state.load {
            return;
        }
        for ((v, stretch), fx) in state
            .sounds
            .iter()
            .zip(&mut self.stretches)
            .zip(&mut self.effects)
        {
            let Some(Some(have)) = cache.frames.get(&v.url) else {
                continue;
            };
            let window = |win| cache.windows.get(&(v.file, win)).map(|w| w.as_slice());
            if fx.chain.is_empty() {
                mix_one(&v.sound, *have, pos, self.rate, out, 1.0, stretch, window);
            } else {
                mix_through(&v.sound, *have, pos, self.rate, out, stretch, fx, window);
            }
        }
        // a play's samples before where it starts are not heard: the card reached them before its first frame showed
        let early = (((state.start - pos) * self.rate).ceil().max(0.0) as usize).min(frames);
        out[..early * CHANNELS].fill(0.0);
        // the composition's master as the export applies it (its gain, then its limiter), then the listening volume,
        // which only the speakers hear
        let master = &state.master;
        let gain = master.gain.map_or(1.0, |g| 10f32.powf(g as f32 / 20.0));
        let limiter = master.true_peak.map(|ceiling| {
            self.limiter
                .get_or_insert_with(|| Limiter::at(self.rate, ceiling, LOOKAHEAD, RELEASE))
        });
        let volume = state.volume;
        match limiter {
            Some(l) => {
                for [a, b] in out.as_chunks_mut::<CHANNELS>().0 {
                    let y = l.frame([*a * gain, *b * gain]);
                    (*a, *b) = (y[0] * volume, y[1] * volume);
                }
            }
            None => out.iter_mut().for_each(|v| *v *= gain * volume),
        }
    }
}

/// One sound added into `out` (stereo at `rate`, its first sample at the film's `from`): its file's samples (48 kHz,
/// `have` frames) read linearly between frames, by window, at its gain and fade. Frames whose window is not read yet
/// add nothing.
#[allow(clippy::too_many_arguments)]
fn mix_one<'a>(
    s: &Sound,
    have: usize,
    from: f64,
    rate: f64,
    out: &mut [f32],
    volume: f32,
    stretch: &mut Stretch,
    window: impl Fn(usize) -> Option<&'a [f32]>,
) {
    let dur = s.dur.unwrap_or(f64::INFINITY);
    if !s.map.is_empty() {
        return mix_timed(s, have, from, rate, out, volume, stretch, window);
    }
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
    // its gain and fade, worked out every GAIN_STEP frames and joined by straight lines between (both change slowly:
    // working them out at every sample was most of a mix's cost)
    let gain = |t: f64| (s.level(t) * s.fade(t, dur)) as f32 * volume;
    let (mut g0, mut g1, mut block) = (0f32, 0f32, usize::MAX);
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
        if n / GAIN_STEP != block {
            block = n / GAIN_STEP;
            let a = from + (block * GAIN_STEP) as f64 / rate - s.at;
            (g0, g1) = (gain(a), gain(a + GAIN_STEP as f64 / rate));
        }
        let g = g0 + (g1 - g0) * ((n % GAIN_STEP) as f32 / GAIN_STEP as f32);
        for (ch, o) in lr.iter_mut().enumerate() {
            let (a, b) = (sample(i, ch), sample(i + 1, ch));
            *o += (a + (b - a) * f) * g;
        }
    }
}

/// A sound at another speed added into `out`, as [`mix_one`] adds one: its frames at [`RATE`] read along its map
/// (`stretch`), joined by straight lines between them at the card's rate.
#[allow(clippy::too_many_arguments)]
fn mix_timed<'a>(
    s: &Sound,
    have: usize,
    from: f64,
    rate: f64,
    out: &mut [f32],
    volume: f32,
    stretch: &mut Stretch,
    window: impl Fn(usize) -> Option<&'a [f32]>,
) {
    let len = s.dur.unwrap_or_else(|| s.map.last().map_or(0.0, |p| p.0));
    let mut held: Option<(usize, Option<&[f32]>)> = None;
    let mut read = |i: i64| -> [f32; 2] {
        if i < 0 || i as usize >= have {
            return [0.0; 2];
        }
        let (win, at) = (i as usize / PER_WIN, (i as usize % PER_WIN) * CHANNELS);
        let w = match held {
            Some((k, w)) if k == win => w,
            _ => {
                let w = window(win);
                held = Some((win, w));
                w
            }
        };
        w.and_then(|w| Some([*w.get(at)?, *w.get(at + 1)?]))
            .unwrap_or([0.0; 2])
    };
    for (n, lr) in out.chunks_mut(CHANNELS).enumerate() {
        let t = from + n as f64 / rate - s.at;
        if t < 0.0 || t >= len {
            continue;
        }
        let x = t * RATE as f64;
        let i = x.floor() as i64;
        let f = (x - i as f64) as f32;
        let ([a, b], [c, d]) = (
            stretch.frame(s, i, &mut read),
            stretch.frame(s, i + 1, &mut read),
        );
        let g = (s.level(t) * s.fade(t, len)) as f32 * volume;
        lr[0] += (a + (c - a) * f) * g;
        lr[1] += (b + (d - b) * f) * g;
    }
}

/// A sound's effects as it plays: its chain, and its last two frames out (at [`RATE`]), which the card's rate reads
/// between.
struct Fx {
    chain: Chain,
    /// the sound's frame the last one out is, and the two last out
    at: i64,
    last: [[f32; 2]; 2],
}

impl Fx {
    fn new(s: &Sound) -> Fx {
        Fx {
            chain: Chain::new(&s.effects),
            at: i64::MIN,
            last: [[0.0; 2]; 2],
        }
    }

    /// Frame `k` of the sound through its effects, `source(j)` its frame `j` before them (silence past `len`): played
    /// on from the frame before, or started again `Chain::preroll` before `k` where playing jumped.
    fn get(&mut self, k: i64, len: i64, source: &mut impl FnMut(i64) -> [f32; 2]) -> [f32; 2] {
        let delay = self.chain.delay() as i64;
        if self.at == i64::MIN || k < self.at - 1 || k > self.at + RATE as i64 {
            let from = (k - (self.chain.preroll() * RATE as f64) as i64).max(0);
            self.chain.restart(from);
            for j in from..from + delay {
                self.chain.frame(if j < len { source(j) } else { [0.0; 2] });
            }
            self.at = from - 1;
        }
        while self.at < k {
            let j = self.at + 1 + delay;
            let y = self.chain.frame(if j < len { source(j) } else { [0.0; 2] });
            self.last = [self.last[1], y];
            self.at += 1;
        }
        if k == self.at {
            self.last[1]
        } else {
            self.last[0]
        }
    }
}

/// A sound with effects added into `out`, as [`mix_one`] adds one: its frames at [`RATE`] (read along its map at
/// another speed) through its effects, joined by straight lines between them at the card's rate.
#[allow(clippy::too_many_arguments)]
fn mix_through<'a>(
    s: &Sound,
    have: usize,
    from: f64,
    rate: f64,
    out: &mut [f32],
    stretch: &mut Stretch,
    fx: &mut Fx,
    window: impl Fn(usize) -> Option<&'a [f32]>,
) {
    let len = if s.map.is_empty() {
        (have as f64 / RATE as f64 - s.skip)
            .max(0.0)
            .min(s.dur.unwrap_or(f64::INFINITY))
    } else {
        s.dur.unwrap_or_else(|| s.map.last().map_or(0.0, |p| p.0))
    };
    let mut held: Option<(usize, Option<&[f32]>)> = None;
    let mut read = |i: i64| -> [f32; 2] {
        if i < 0 || i as usize >= have {
            return [0.0; 2];
        }
        let (win, at) = (i as usize / PER_WIN, (i as usize % PER_WIN) * CHANNELS);
        let w = match held {
            Some((k, w)) if k == win => w,
            _ => {
                let w = window(win);
                held = Some((win, w));
                w
            }
        };
        w.and_then(|w| Some([*w.get(at)?, *w.get(at + 1)?]))
            .unwrap_or([0.0; 2])
    };
    let first = (s.skip * RATE as f64).round() as i64;
    let timed = !s.map.is_empty();
    let mut source = |k: i64| {
        if timed {
            stretch.frame(s, k, &mut read)
        } else {
            read(first + k)
        }
    };
    let frames = (len * RATE as f64).round() as i64;
    // a room in its effects rings on past its end, at the gain the sound ended with
    let ring = moga_gpu::effects::ring(&s.effects);
    for (n, lr) in out.chunks_mut(CHANNELS).enumerate() {
        let t = from + n as f64 / rate - s.at;
        if t < 0.0 || t >= len + ring {
            continue;
        }
        let x = t * RATE as f64;
        let i = x.floor() as i64;
        let f = (x - i as f64) as f32;
        let [a, b] = fx.get(i, frames, &mut source);
        let [c, d] = fx.get(i + 1, frames, &mut source);
        let g = (s.level(t.min(len)) * s.fade(t.min(len), len)) as f32;
        lr[0] += (a + (c - a) * f) * g;
        lr[1] += (b + (d - b) * f) * g;
    }
}

/// The windows of `s` the film's stretch [from, to) plays, when its file has `have` frames: along its map for one at
/// another speed, with a little either side for the grains' search.
fn windows_of(s: &Sound, have: usize, from: f64, to: f64) -> std::ops::Range<usize> {
    // a sound with effects runs them from a little before where it is heard (Fx::get)
    let from = if s.effects.is_empty() {
        from
    } else {
        from - moga_gpu::effects::preroll(&s.effects)
    };
    if !s.map.is_empty() {
        let len = s.dur.unwrap_or_else(|| s.map.last().map_or(0.0, |p| p.0));
        let (a, b) = ((from - s.at).max(0.0), (to - s.at).min(len));
        if b <= a || have == 0 {
            return 0..0;
        }
        // the file's seconds it plays between a and b: its map's points there, and its ends
        let mut lo = s.source(a).min(s.source(b));
        let mut hi = s.source(a).max(s.source(b));
        for &(t, x) in &s.map {
            if t > a && t < b {
                (lo, hi) = (lo.min(x), hi.max(x));
            }
        }
        let first = (((lo - 0.05) * RATE as f64).max(0.0) as usize).min(have - 1) / PER_WIN;
        let last = (((hi + 0.05) * RATE as f64).max(0.0) as usize).min(have - 1) / PER_WIN;
        return first..last + 1;
    }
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
/// something new and every so often while it plays, the soonest first and [`READERS`] at a time; those outside let go.
/// A sound first heard of is opened first, all of them at once, as an editor conforms its clips' sound before it plays
/// them (the server decodes each file once, then answers by range).
fn fetcher(shared: &Shared, nudged: &std::sync::mpsc::Receiver<()>) {
    loop {
        let (load, voices, film) = {
            let state = shared.state.lock().expect("sound state");
            (
                state.load,
                state.sounds.clone(),
                state.film_at(Instant::now()),
            )
        };
        let unknown: Vec<String> = {
            let mut cache = shared.cache.lock().expect("sound cache");
            if cache.load != load {
                cache.load = load;
                cache.windows.clear();
            }
            let mut unknown: Vec<String> = voices
                .iter()
                .filter(|v| !cache.frames.contains_key(&v.url))
                .map(|v| v.url.clone())
                .collect();
            unknown.dedup();
            unknown
        };
        in_parallel(unknown, |url| {
            let have = frames_of(&url);
            let mut cache = shared.cache.lock().expect("sound cache");
            if let Some((_, true)) = have {
                cache.making.insert(url.clone(), Instant::now());
            }
            cache.frames.insert(url, have.map(|h| h.0));
        });
        // a sound whose noise is being taken out: asked again every few seconds, and read again once it is done
        let due: Vec<String> = {
            let cache = shared.cache.lock().expect("sound cache");
            cache
                .making
                .iter()
                .filter(|(_, at)| at.elapsed() >= MAKING_EVERY)
                .map(|(u, _)| u.clone())
                .collect()
        };
        for url in due {
            let done = !matches!(frames_of(&url), Some((_, true)));
            let mut cache = shared.cache.lock().expect("sound cache");
            if !done {
                cache.making.insert(url, Instant::now());
                continue;
            }
            cache.making.remove(&url);
            for v in voices.iter().filter(|v| v.url == url) {
                cache.windows.retain(|k, _| k.0 != v.file);
            }
        }
        // each window wanted, with the film's time it starts playing at
        let mut wanted: HashMap<(usize, usize), (f64, String)> = HashMap::new();
        {
            let cache = shared.cache.lock().expect("sound cache");
            for v in &voices {
                let Some(Some(have)) = cache.frames.get(&v.url) else {
                    continue;
                };
                for win in windows_of(&v.sound, *have, film - 0.5, film + AHEAD) {
                    let at = v.sound.at + win as f64 * WINDOW - v.sound.skip;
                    let e = wanted.entry((v.file, win)).or_insert((at, v.url.clone()));
                    e.0 = e.0.min(at);
                }
            }
        }
        // the soonest first, so what plays next comes in first
        let mut missing: Vec<((usize, usize), f64, String)> = {
            let cache = shared.cache.lock().expect("sound cache");
            wanted
                .iter()
                .filter(|(k, _)| !cache.windows.contains_key(*k))
                .map(|(k, (at, url))| (*k, *at, url.clone()))
                .collect()
        };
        missing.sort_by(|a, b| a.1.total_cmp(&b.1));
        in_parallel(missing, |(key, _, url)| {
            if shared.state.lock().expect("sound state").load != load {
                return;
            }
            match read_window(&url, key.1) {
                Ok(samples) => {
                    let mut cache = shared.cache.lock().expect("sound cache");
                    if cache.load == load {
                        cache.windows.insert(key, Arc::new(samples));
                    }
                }
                Err(e) => log::warn!("stage sound: {url}: {e}"),
            }
        });
        shared
            .cache
            .lock()
            .expect("sound cache")
            .windows
            .retain(|k, _| wanted.contains_key(k));
        match nudged.recv_timeout(Duration::from_millis(250)) {
            Ok(()) | Err(RecvTimeoutError::Timeout) => {}
            Err(RecvTimeoutError::Disconnected) => return,
        }
        // the nudges that came meanwhile are one
        while nudged.try_recv().is_ok() {}
    }
}

/// `work` done on each of `items`, [`READERS`] at a time, taken in order.
fn in_parallel<T: Send>(items: Vec<T>, work: impl Fn(T) + Sync) {
    if items.is_empty() {
        return;
    }
    let queue = Mutex::new(std::collections::VecDeque::from(items));
    std::thread::scope(|scope| {
        for _ in 0..READERS {
            scope.spawn(|| {
                loop {
                    let Some(item) = queue.lock().expect("read queue").pop_front() else {
                        return;
                    };
                    work(item);
                }
            });
        }
    });
}

/// How many frames the sound at `url` has: None when it has no sound (a video with none) or cannot be read.
/// How often a sound the server is taking the noise out of is asked about again.
const MAKING_EVERY: Duration = Duration::from_secs(2);

/// A sound's frames, and whether the server plays it as recorded for now while it takes its noise out.
fn frames_of(url: &str) -> Option<(usize, bool)> {
    #[derive(serde::Deserialize)]
    struct Meta {
        frames: usize,
        rate: u32,
        channels: usize,
        #[serde(default)]
        making: bool,
    }
    let meta: Meta = ureq::get(&format!("{url}&meta"))
        .call()
        .ok()?
        .body_mut()
        .read_json()
        .ok()?;
    // the server conforms every sound to the mix's rate and channels (ops/sound-conform.ts)
    (meta.frames > 0 && meta.rate == RATE && meta.channels == CHANNELS)
        .then_some((meta.frames, meta.making))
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

    /// A video linked from outside the project is heard too, asked for by its absolute path.
    #[test]
    fn a_linked_video_has_a_voice() {
        let linked = std::env::temp_dir().join("take.mov");
        let mut s = sound(0.0, 0.0, None);
        s.src = linked.to_string_lossy().into_owned();
        let heard = voices(&[sound(0.0, 0.0, None), s.clone()], "http://stage");
        assert_eq!(heard.len(), 2);
        assert!(heard[1].url.ends_with(&encode(&s.src)), "{}", heard[1].url);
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
        mix_one(
            &s,
            have,
            from,
            RATE as f64,
            &mut out,
            1.0,
            &mut Stretch::default(),
            |win| {
                let a = win * PER_WIN * CHANNELS;
                pcm.get(a..(a + PER_WIN * CHANNELS).min(pcm.len()))
            },
        );
        let worst = whole
            .iter()
            .zip(&out)
            .map(|(a, b)| (a - b).abs())
            .fold(0f32, f32::max);
        assert!(worst < 1e-4, "worst {worst}");
    }

    /// A sound with effects, played buffer after buffer from a seek, is heard as the export mixes it there.
    #[test]
    fn a_sound_with_effects_played_from_a_seek_is_the_export_mix() {
        use moga_gpu::effects::{Effect, Level};
        let have = PER_WIN * 3;
        let pcm: Vec<f32> = (0..have)
            .flat_map(|i| {
                let t = i as f64 / RATE as f64;
                // a word every half second over a low hum
                let word = if (t * 2.0) as i64 % 2 == 0 { 0.6 } else { 0.01 };
                let v = (word * (2.0 * std::f64::consts::PI * 300.0 * t).sin()
                    + 0.05 * (2.0 * std::f64::consts::PI * 50.0 * t).sin())
                    as f32;
                [v, v]
            })
            .collect();
        let effect = |kind: &str, values: &[(&str, f64)]| Effect {
            kind: kind.into(),
            values: values
                .iter()
                .map(|(k, v)| (k.to_string(), Level::Still(*v)))
                .collect(),
            choice: None,
        };
        let mut s = sound(0.5, 0.0, Some(5.0));
        s.effects = vec![
            effect("highPass", &[("frequency", 100.0)]),
            effect("compressor", &[("threshold", -24.0), ("ratio", 4.0)]),
            effect("limiter", &[("ceiling", -3.0)]),
        ];
        let (from, len) = (2.3, 1.0);
        let whole = moga_gpu::mix::mix(std::slice::from_ref(&s), |_| Some(&pcm), from, len)
            .expect("mixes")
            .expect("plays");
        let mut out = vec![0f32; whole.len()];
        let mut fx = Fx::new(&s);
        let buffer = 512 * CHANNELS;
        for (k, chunk) in out.chunks_mut(buffer).enumerate() {
            let at = from + (k * 512) as f64 / RATE as f64;
            mix_through(
                &s,
                have,
                at,
                RATE as f64,
                chunk,
                &mut Stretch::default(),
                &mut fx,
                |win| {
                    let a = win * PER_WIN * CHANNELS;
                    pcm.get(a..(a + PER_WIN * CHANNELS).min(pcm.len()))
                },
            );
        }
        let worst = whole
            .iter()
            .zip(&out)
            .map(|(a, b)| (a - b).abs())
            .fold(0f32, f32::max);
        assert!(worst < 1e-4, "worst {worst}");
    }

    /// A room's tail rings on past the end of its sound, played from a seek into it as the export mixes it there.
    #[test]
    fn a_rooms_tail_past_the_sound_is_heard_as_the_export_mixes_it() {
        use moga_gpu::effects::{Effect, Level};
        let have = PER_WIN;
        let pcm: Vec<f32> = (0..have)
            .flat_map(|i| {
                let v =
                    (0.5 * (std::f64::consts::TAU * 330.0 * i as f64 / RATE as f64).sin()) as f32;
                [v, v]
            })
            .collect();
        let mut s = sound(0.5, 0.0, None);
        s.effects = vec![Effect {
            kind: "reverb".into(),
            values: [("size", 70.0), ("mix", 50.0)]
                .iter()
                .map(|(k, v)| (k.to_string(), Level::Still(*v)))
                .collect(),
            choice: None,
        }];
        // just after the file ends
        let (from, len) = (0.5 + have as f64 / RATE as f64 + 0.1, 0.5);
        let whole = moga_gpu::mix::mix(std::slice::from_ref(&s), |_| Some(&pcm), from, len)
            .expect("mixes")
            .expect("its room is heard there");
        let mut out = vec![0f32; whole.len()];
        let mut fx = Fx::new(&s);
        for (k, chunk) in out.chunks_mut(512 * CHANNELS).enumerate() {
            let at = from + (k * 512) as f64 / RATE as f64;
            mix_through(
                &s,
                have,
                at,
                RATE as f64,
                chunk,
                &mut Stretch::default(),
                &mut fx,
                |win| {
                    let a = win * PER_WIN * CHANNELS;
                    pcm.get(a..(a + PER_WIN * CHANNELS).min(pcm.len()))
                },
            );
        }
        let loudest = out.iter().fold(0f32, |a, v| a.max(v.abs()));
        assert!(loudest > 0.01, "{loudest}");
        let worst = whole
            .iter()
            .zip(&out)
            .map(|(a, b)| (a - b).abs())
            .fold(0f32, f32::max);
        assert!(worst < 1e-4, "worst {worst}");
    }

    /// A sound at another speed mixed by window, buffer after buffer, matches the export's mix of it.
    #[test]
    fn a_sound_at_another_speed_mixed_by_window_is_the_export_mix() {
        let have = PER_WIN * 3;
        let pcm: Vec<f32> = (0..have)
            .flat_map(|i| {
                let v = (std::f64::consts::TAU * 330.0 * i as f64 / RATE as f64).sin() as f32;
                [v, -v]
            })
            .collect();
        let mut s = sound(0.5, 0.0, Some(3.0));
        s.map = vec![(0.0, 0.5), (1.0, 2.5), (2.0, 2.5), (3.0, 3.5)];
        let (from, len) = (0.6, 2.8);
        let whole = moga_gpu::mix::mix(std::slice::from_ref(&s), |_| Some(&pcm), from, len)
            .expect("mixes")
            .expect("plays");
        let mut out = vec![0f32; whole.len()];
        let mut stretch = Stretch::default();
        // in buffers of 512 frames, as the card asks
        for (k, buf) in out.chunks_mut(512 * CHANNELS).enumerate() {
            mix_one(
                &s,
                have,
                from + (k * 512) as f64 / RATE as f64,
                RATE as f64,
                buf,
                1.0,
                &mut stretch,
                |win| {
                    let a = win * PER_WIN * CHANNELS;
                    pcm.get(a..(a + PER_WIN * CHANNELS).min(pcm.len()))
                },
            );
        }
        let worst = whole
            .iter()
            .zip(&out)
            .map(|(a, b)| (a - b).abs())
            .fold(0f32, f32::max);
        assert!(worst < 1e-4, "worst {worst}");
        assert_eq!(windows_of(&s, have, 0.5, 1.5), 0..2);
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
            &mut Stretch::default(),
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
                sounds: vec![Voice {
                    sound: s,
                    url: url.clone(),
                    file: 0,
                }],
                playing: true,
                film: 0.9,
                at: Some(start),
                volume: 0.8,
                ..State::default()
            }),
            cache: Mutex::new(Cache {
                load: 1,
                frames: HashMap::from([(url.clone(), Some(PER_WIN))]),
                windows: HashMap::from([((0, 0), Arc::new(vec![1f32; PER_WIN * CHANNELS]))]),
                making: HashMap::new(),
            }),
            silent: AtomicBool::new(false),
            clock: Mutex::new(None),
            corrections: AtomicU64::new(0),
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

    /// A 5-minute play whose sound card runs 0.1 % fast against the display, each buffer's instant read 2 ms late
    /// at most: drawn on the display's clock (the stage telling the card where the film is), the card is moved
    /// back to the picture again and again; drawn on the card's (#2227), never, and the picture stays within a
    /// millisecond of the sound heard.
    #[test]
    fn a_play_on_the_cards_clock_never_moves_the_sound() {
        fn play(on_card: bool) -> (u64, f64) {
            let shared = Shared {
                state: Mutex::new(State {
                    load: 1,
                    sounds: vec![Voice {
                        sound: sound(0.0, 0.0, None),
                        url: "http://s/sound?src=media/a.wav".into(),
                        file: 0,
                    }],
                    volume: 1.0,
                    ..State::default()
                }),
                cache: Mutex::new(Cache::default()),
                silent: AtomicBool::new(false),
                clock: Mutex::new(None),
                corrections: AtomicU64::new(0),
            };
            let start = Instant::now();
            let at = |secs: f64| start + Duration::from_secs_f64(secs);
            let mut mixer = Mixer::new(RATE as f64);
            let buffer = 480; // 10 ms of the card's samples, played in 10 ms / 1.001 of the system's
            let card_period = 0.010 / 1.001;
            let display_period = 1.0 / 60.0;
            let latency = 0.020;
            let (mut card, mut display) = (0usize, 1usize);
            let mut worst: f64 = 0.0;
            // the last buffer's first sample: when it truly leaves the speakers, and its film time
            let mut played: Option<(f64, f64)> = None;
            // the play starts at 2 s, its first frame shown at the first display frame
            let first = at(display_period);
            {
                let mut state = shared.state.lock().unwrap();
                state.playing = true;
                state.film = 2.0;
                state.start = 2.0;
                state.at = Some(first);
                state.moves = 1;
            }
            let display_t = |d: usize| 2.0 + (d as f64 - 1.0) * display_period;
            while display as f64 * display_period < 300.0 {
                let next_card = card as f64 * card_period;
                let next_display = display as f64 * display_period;
                if next_card <= next_display {
                    // the callback runs up to 2 ms late; it reads the time then
                    let late = ((card * 7919) % 2000) as f64 * 1e-6;
                    let heard = at(next_card + late + latency);
                    let mut out = vec![0f32; buffer * CHANNELS];
                    mixer.fill(&shared, heard, &mut out);
                    if let Some(pos) = mixer.pos {
                        played = Some((next_card + latency, pos - buffer as f64 / RATE as f64));
                    }
                    card += 1;
                } else {
                    let shown = at(next_display);
                    let now = at(next_display - 0.012);
                    let t = if on_card {
                        heard(&shared, shown, now).unwrap_or_else(|| display_t(display))
                    } else {
                        display_t(display)
                    };
                    // what is truly heard at `shown`: the card's samples, at its own rate
                    if let Some((when, pos)) = played
                        && display as f64 * display_period > 1.0
                    {
                        worst = worst.max((t - (pos + (next_display - when) * 1.001)).abs());
                    }
                    let mut state = shared.state.lock().unwrap();
                    let moved = (state.film_at(shown) - t).abs() > SLIP;
                    state.film = t;
                    state.at = Some(shown);
                    if moved {
                        state.moves += 1;
                        state.start = t;
                    }
                    drop(state);
                    display += 1;
                }
            }
            (shared.corrections.load(Ordering::Relaxed), worst)
        }
        let (moved, _) = play(false);
        assert!(
            moved >= 5,
            "the display's clock moved the card {moved} times"
        );
        let (moved, worst) = play(true);
        assert_eq!(moved, 0, "the card's clock moved it");
        assert!(worst < 0.002, "the picture was {worst} s from the sound");
    }

    /// The card's clock follows its samples, not each buffer's jittery instant: 2 ms of jitter becomes well under one.
    #[test]
    fn the_cards_clock_smooths_its_buffers_instants() {
        let start = Instant::now();
        let mut clock = None;
        let mut worst: f64 = 0.0;
        for k in 0..2000usize {
            let film = k as f64 * 0.01;
            let jitter = ((k * 7919) % 2000) as f64 * 1e-6;
            let c = CardClock::heard(
                clock,
                start + Duration::from_secs_f64(film + jitter),
                film,
                1,
            );
            clock = Some(c);
            if k > 200 {
                let truth = start + Duration::from_secs_f64(film + 0.001);
                worst = worst.max((c.film_at(truth) - film).abs());
            }
        }
        assert!(worst < 0.0005, "{worst}");
    }

    /// The composition's master is heard as the export applies it: a sine at full scale raised 6 dB and held under
    /// −1 dBTP by the same limiter, sample for sample but for the limiter's delay, before the listening volume.
    #[test]
    fn the_master_is_heard_as_the_export_writes_it() {
        let url = "http://s/sound?src=media/a.wav".to_string();
        let sine: Vec<f32> = (0..PER_WIN)
            .flat_map(|i| {
                let v = (std::f64::consts::TAU * 997.0 * i as f64 / RATE as f64).sin() as f32;
                [v, v]
            })
            .collect();
        let master = Master {
            gain: Some(6.0),
            true_peak: Some(-1.0),
            ..Master::default()
        };
        let start = Instant::now();
        let shared = Shared {
            state: Mutex::new(State {
                load: 1,
                sounds: vec![Voice {
                    sound: sound(0.0, 0.0, None),
                    url: url.clone(),
                    file: 0,
                }],
                master: master.clone(),
                playing: true,
                at: Some(start),
                volume: 0.5,
                ..State::default()
            }),
            cache: Mutex::new(Cache {
                load: 1,
                frames: HashMap::from([(url.clone(), Some(PER_WIN))]),
                windows: HashMap::from([((0, 0), Arc::new(sine.clone()))]),
                making: HashMap::new(),
            }),
            silent: AtomicBool::new(false),
            clock: Mutex::new(None),
            corrections: AtomicU64::new(0),
        };
        let mut mixer = Mixer::new(RATE as f64);
        let mut heard = vec![];
        for k in 0..50 {
            let mut out = vec![0f32; 480 * CHANNELS];
            mixer.fill(&shared, start + Duration::from_millis(10 * k), &mut out);
            heard.extend(out);
        }
        let mut export = sine[..heard.len()].to_vec();
        moga_gpu::loudness::master(&mut export, &master);
        let delay = Limiter::new(-1.0, LOOKAHEAD, RELEASE).delay() * CHANNELS;
        // the export's limiter looks past the end of the stretch it is given; the card's does not yet
        let n = heard.len() - delay - 2 * 48 * CHANNELS;
        for k in 0..n {
            assert!(
                (heard[k + delay] - export[k] * 0.5).abs() < 1e-6,
                "sample {k}: {} {}",
                heard[k + delay],
                export[k] * 0.5
            );
        }
    }

    /// A stress run against a running stage server (`MOGA_STRESS_SOURCE`: an `/api/engine-source` URL): its sounds read
    /// and mixed as a 30 s play from 0 would, the card asking 10 ms at a time on the wall clock. Prints how long until
    /// every sound playing at 0 s was read, how many buffers played a sound whose window was not in yet, and what a
    /// buffer's mix costs. `cargo test --release stress -- --ignored --nocapture`.
    #[test]
    #[ignore]
    fn stress() {
        let Ok(source) = std::env::var("MOGA_STRESS_SOURCE") else {
            return;
        };
        let origin = source
            .split("/api/engine-source")
            .next()
            .unwrap()
            .to_string();
        let got: serde_json::Value = ureq::get(&source)
            .call()
            .unwrap()
            .body_mut()
            .read_json()
            .unwrap();
        let sounds: Vec<Sound> = serde_json::from_value(got["sounds"].clone()).unwrap();
        let shared = Arc::new(Shared {
            state: Mutex::new(State {
                volume: 1.0,
                ..State::default()
            }),
            cache: Mutex::new(Cache::default()),
            silent: AtomicBool::new(false),
            clock: Mutex::new(None),
            corrections: AtomicU64::new(0),
        });
        let (nudge, nudged) = channel::<()>();
        let read = shared.clone();
        std::thread::spawn(move || fetcher(&read, &nudged));
        let start = Instant::now();
        {
            let mut state = shared.state.lock().unwrap();
            state.load = 1;
            state.sounds = voices(&sounds, &origin);
            state.playing = true;
            state.film = 0.0;
            state.at = Some(start);
        }
        nudge.send(()).unwrap();
        let mut mixer = Mixer::new(RATE as f64);
        let buffer = 480;
        let (mut late, mut buffers, mut first_full) = (0usize, 0usize, None);
        let mut cost = Duration::ZERO;
        let mut worst = Duration::ZERO;
        let mut out = vec![0f32; buffer * CHANNELS];
        let end = start + Duration::from_secs(30);
        let mut next = start;
        while next < end {
            std::thread::sleep(next.saturating_duration_since(Instant::now()));
            let now = Instant::now();
            out.iter_mut().for_each(|o| *o = 0.0);
            let t0 = Instant::now();
            mixer.fill(&shared, now, &mut out);
            let took = t0.elapsed();
            cost += took;
            worst = worst.max(took);
            buffers += 1;
            // every sound playing now has its window in
            let film = (now - start).as_secs_f64();
            let state = shared.state.lock().unwrap();
            let cache = shared.cache.lock().unwrap();
            let mut missing = 0;
            for v in &state.sounds {
                let Some(Some(have)) = cache.frames.get(&v.url) else {
                    if !cache.frames.contains_key(&v.url) {
                        missing += 1;
                    }
                    continue;
                };
                for win in windows_of(&v.sound, *have, film, film + 0.01) {
                    if !cache.windows.contains_key(&(v.file, win)) {
                        missing += 1;
                    }
                }
            }
            drop((state, cache));
            if missing > 0 {
                late += 1;
            } else if first_full.is_none() {
                first_full = Some(now - start);
            }
            next += Duration::from_millis(10);
        }
        println!(
            "sounds {} | all in after {:?} | buffers late {late}/{buffers} | busy {} | mix avg {:?} worst {:?}",
            sounds.len(),
            first_full,
            mixer.busy,
            cost / buffers as u32,
            worst
        );
        drop(nudge);
    }

    #[test]
    fn a_path_is_encoded_as_a_query_value() {
        assert_eq!(encode("media/a b&c.wav"), "media/a%20b%26c.wav");
    }
}
