//! A TSX composition's sound track: each `<Audio>` and each `<Video>`'s own sound placed on the film's clock, as the
//! mixer takes it (engine/src/mix.rs `Sound`, core/types.ts `Sound`). It is the one track: an export mixes it, and the
//! Studio's previews play it, natively and in the browser, as the engine they draw with answers it (`sounds`), so what
//! is heard while editing is what is exported (docs/decisions/media.md#speed-sound). A video's own sound is marked
//! `video`: a file with none adds nothing.
//!
//! On the way down each group's own time is applied as it is drawn: nothing outside [start, start + duration), its
//! children's clock moved by `start` and `offset`, and run at its `speed` or along its `time`. A sound plays from its
//! `start` on its parent's clock, `offset` seconds into its file, until its file ends or a group (or the composition)
//! ends; cut at the front, it is heard from further in. Its volume is read on its own clock: a still one is its
//! `volume`, a keyed or worked-out one its curve sampled [`GAIN_RATE`] times a second and joined by straight lines.
//!
//! A sound whose file does not run at the film's pace (its own `speed`, keyed or not, or `time`, or a group's around
//! it) plays its file along a time map (docs/decisions/media.md#speed): its file's second sampled [`GAIN_RATE`] times
//! a second as `Node::own_time` works it out through each clock above it, joined by straight lines, so the mixer reads
//! no curve of its own (engine/src/mix.rs `Stretch`); its `pitch` says whether it keeps its pitch.

use serde::{Deserialize, Serialize};

use crate::format::{At, Comp, Kind, Node, Param, Value};
use crate::sound_effects::{Effect, Level};

/// Points a second of a keyed volume's curve, a time map's and a clock's at another speed.
pub const GAIN_RATE: f64 = 60.0;

/// One sound of the film, in seconds: placed at `at`, from `in` seconds into its file, for at most `dur`.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Sound {
    /// the `<Audio>` or `<Video>` element it is
    pub id: String,
    pub src: String,
    /// a `<Video>`'s own sound, which its file may not have
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub video: bool,
    pub at: f64,
    #[serde(rename = "in", skip_serializing_if = "is_zero")]
    pub skip: f64,
    /// where its group or the composition ends; its file may end sooner
    pub dur: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub volume: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub fade_in: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub fade_out: Option<f64>,
    /// a keyed volume: [seconds from `at`, level] points, in place of `volume`
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub gain: Vec<(f64, f64)>,
    /// at another speed: [seconds from `at`, its file's second] points, in place of `in + t`
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub map: Vec<(f64, f64)>,
    /// `shift` when its pitch moves with its speed; kept when not written
    #[serde(skip_serializing_if = "Option::is_none")]
    pub pitch: Option<String>,
    /// its own effects, in the order they run, before its volume and fades
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub effects: Vec<Effect>,
    /// the film second at 0 on its own clock, which its volume's keys are written on, when that is not the film's 0
    /// (a parent at another speed gives it `map` instead): what an operation writing those keys from film
    /// seconds (duck_music) takes away
    #[serde(skip_serializing_if = "Option::is_none")]
    pub clock: Option<f64>,
    /// seconds its effects go on sounding once it ends (a room's tail, [`crate::sound_effects::ring`]): it is heard
    /// that much past its end
    #[serde(skip_serializing_if = "is_zero")]
    pub tail: f64,
}

fn is_zero(v: &f64) -> bool {
    *v == 0.0
}

/// The composition's sounds.
#[derive(Debug, Default, Serialize)]
pub struct Track {
    pub sounds: Vec<Sound>,
    /// what is done to their mix as a whole; left out when nothing is
    #[serde(skip_serializing_if = "Master::is_none")]
    pub master: Master,
}

/// What a composition does to its sounds' mix as a whole (docs/decisions/media.md#loudness): one gain, then a
/// limiter holding its true peak under a ceiling. `loudness` is what normalize_loudness brought it to, kept to tell
/// when the mix has moved since; it changes nothing heard.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Master {
    /// integrated loudness it was brought to, LUFS
    #[serde(skip_serializing_if = "Option::is_none")]
    pub loudness: Option<f64>,
    /// dB
    #[serde(skip_serializing_if = "Option::is_none")]
    pub gain: Option<f64>,
    /// the limiter's ceiling, dBTP; no limiter when not written
    #[serde(skip_serializing_if = "Option::is_none")]
    pub true_peak: Option<f64>,
}

impl Master {
    pub fn is_none(&self) -> bool {
        *self == Master::default()
    }
}

/// How an element's parent time follows the film's.
#[derive(Clone)]
enum Time {
    /// the film's less this many seconds: every clock above it runs at the film's pace
    Shift(f64),
    /// along these (film second, parent second) points, joined by straight lines and never going back: a clock above
    /// it runs at another speed
    Map(Vec<(f64, f64)>),
}

/// A clock on the way down: an element's parent time as the film's goes ([`Time`]), heard only inside the film's
/// [lo, hi).
#[derive(Clone)]
struct Clock {
    time: Time,
    lo: f64,
    hi: f64,
}

impl Clock {
    /// The parent's second at the film's `t`.
    fn parent(&self, t: f64) -> f64 {
        match &self.time {
            Time::Shift(zero) => t - zero,
            Time::Map(p) => along(p, t),
        }
    }

    /// The first film second at which the parent's clock reaches `tau`: infinite when it never does.
    fn film(&self, tau: f64) -> f64 {
        match &self.time {
            Time::Shift(zero) => zero + tau,
            Time::Map(p) => {
                let k = p.partition_point(|q| q.1 < tau);
                match k {
                    0 => f64::NEG_INFINITY,
                    k if k == p.len() => f64::INFINITY,
                    k => {
                        let ((a, pa), (b, pb)) = (p[k - 1], p[k]);
                        a + (b - a) * (tau - pa) / (pb - pa)
                    }
                }
            }
        }
    }

    /// The clock of what a group holds, or none when nothing of it is heard.
    fn inside(&self, g: &Node) -> Option<Clock> {
        let start = g.num("start", 0.0, 0.0);
        let duration = g.num("duration", 0.0, f64::INFINITY);
        let begin = self.film(start);
        let end = match self.time {
            Time::Shift(_) => begin + duration,
            Time::Map(_) => self.film(start + duration),
        };
        let (lo, hi) = (self.lo.max(begin), self.hi.min(end));
        if lo >= hi {
            return None;
        }
        let offset = g.num("offset", 0.0, 0.0);
        let time = match &self.time {
            Time::Shift(_) if g.same_speed() => Time::Shift(begin - offset),
            Time::Map(p) if g.same_speed() => {
                Time::Map(p.iter().map(|&(t, q)| (t, q - start + offset)).collect())
            }
            _ if !hi.is_finite() => return None,
            _ => Time::Map(samples(lo, hi, |t| {
                g.own_time(At::from(self.parent(t)), start)
            })),
        };
        Some(Clock { time, lo, hi })
    }
}

/// The value at `t` along points joined by straight lines, flat before the first and after the last.
fn along(p: &[(f64, f64)], t: f64) -> f64 {
    let k = p.partition_point(|q| q.0 <= t);
    match k {
        0 => p.first().map_or(0.0, |q| q.1),
        k if k == p.len() => p[k - 1].1,
        k => {
            let ((a, va), (b, vb)) = (p[k - 1], p[k]);
            va + (vb - va) * (t - a) / (b - a)
        }
    }
}

/// `f` from `lo` to `hi` (film seconds), [`GAIN_RATE`] points a second with both ends.
fn samples(lo: f64, hi: f64, f: impl Fn(f64) -> f64) -> Vec<(f64, f64)> {
    let n = ((hi - lo) * GAIN_RATE).ceil().max(1.0) as usize;
    (0..=n)
        .map(|k| (lo + k as f64 / GAIN_RATE).min(hi))
        .map(|t| (t, f(t)))
        .collect()
}

/// The composition's sound track.
pub fn track(c: &Comp) -> Track {
    track_of(c, &[])
}

/// The sounds of the elements named in `heard` and of what they hold, or the whole track with none named: what a
/// preview of one element plays. Each stays where the film has it, at the level it has there.
pub fn track_of(c: &Comp, heard: &[&str]) -> Track {
    let mut out = Track {
        master: c.master.clone(),
        ..Track::default()
    };
    walk(
        &c.nodes,
        &Clock {
            time: Time::Shift(0.0),
            lo: 0.0,
            hi: c.duration,
        },
        heard,
        &mut out,
    );
    out
}

/// Whether it is never drawn nor heard: `when` written as 0 (an element switched off, `off`, is given that).
fn off(n: &Node) -> bool {
    matches!(n.props.get("when"), Some(Param::Fixed(Value::Num(v))) if *v == 0.0)
}

fn walk(nodes: &[Node], clock: &Clock, heard: &[&str], out: &mut Track) {
    for n in nodes {
        // the copy of the picture a shadow or a glow draws under it is seen, not heard again
        if off(n) || n.effect_pass {
            continue;
        }
        // all of what an element named holds is heard
        let heard = if heard.contains(&n.id.as_str()) {
            &[]
        } else {
            heard
        };
        match n.kind {
            Kind::Audio | Kind::Video if heard.is_empty() => out.sounds.extend(sound(n, clock)),
            Kind::Audio | Kind::Video => {}
            Kind::Group => {
                if let Some(inner) = clock.inside(n) {
                    walk(&n.children, &inner, heard, out);
                }
            }
            _ => walk(&n.children, clock, heard, out),
        }
    }
}

/// An element's sound on the film's clock, none when it plays outside it, has no file or is silent throughout.
fn sound(n: &Node, clock: &Clock) -> Option<Sound> {
    let src = n.str("src").filter(|s| !s.is_empty())?;
    let start = n.num("start", 0.0, 0.0);
    let begin = clock.film(start);
    let at = begin.max(clock.lo);
    // it plays for its own `duration` (on its parent's clock), or to the end of what it is in
    let duration = n.num("duration", 0.0, f64::INFINITY);
    let end = match clock.time {
        Time::Shift(_) => begin + duration,
        Time::Map(_) => clock.film(start + duration),
    };
    let hi = clock.hi.min(end);
    if at >= hi {
        return None;
    }
    let cut = match clock.time {
        Time::Shift(_) => at - begin,
        Time::Map(_) => clock.parent(at) - start,
    };
    let dur = hi - at;
    let positive = |k: &str| Some(n.num(k, 0.0, 0.0)).filter(|v| *v > 0.0);
    let (fade_in, fade_out) = (positive("fadeIn"), positive("fadeOut"));
    let mut s = Sound {
        id: n.id.clone(),
        src,
        video: n.kind == Kind::Video,
        at,
        skip: n.num("offset", 0.0, 0.0).max(0.0) + cut,
        dur,
        volume: None,
        fade_in: fade_in.filter(|_| cut == 0.0),
        fade_out,
        gain: vec![],
        map: vec![],
        pitch: None,
        effects: vec![],
        clock: match clock.time {
            Time::Shift(_) if begin != 0.0 => Some(begin),
            _ => None,
        },
        tail: 0.0,
    };
    // each effect's values as its keys are read: on the clock its sound is placed on (keys written from the sound's
    // start are moved there with it, as its volume's are)
    s.effects = effects(n, |t| clock.parent(at + t), dur);
    s.tail = crate::sound_effects::ring(&s.effects);
    if !n.same_speed() || matches!(clock.time, Time::Map(_)) {
        s.map = time_map(n, clock, at, dur);
        s.skip = s.map.first()?.1;
        s.pitch = n.str("pitch").filter(|p| p == "shift");
    }
    // a fade in that a cut at the front leaves part of is part of the curve, as is a volume that changes
    let partial_fade = fade_in.filter(|f| cut > 0.0 && cut < *f);
    // the track it is on scales it, keys and all (format.rs track_volume)
    let track = match n.props.get(crate::format::TRACK_GAIN) {
        Some(Param::Fixed(Value::Num(g))) => g.max(0.0),
        _ => 1.0,
    };
    let still = match n.props.get("volume") {
        None => Some(track),
        Some(Param::Fixed(Value::Num(v))) => Some(*v * track),
        Some(_) => None,
    };
    match (still, partial_fade) {
        (Some(v), None) => {
            if v <= 0.0 {
                return None;
            }
            s.volume = (v != 1.0).then_some(v);
        }
        _ => {
            let level = |t: f64| {
                let v = n
                    .num("volume", At::from(clock.parent(at + t)), 1.0)
                    .max(0.0);
                v * track * partial_fade.map_or(1.0, |f| ((cut + t) / f).min(1.0))
            };
            s.gain = curve(level, dur);
            if s.gain.iter().all(|&(_, v)| v == 0.0) {
                return None;
            }
        }
    }
    Some(s)
}

/// The effects an `<Audio>` or a `<Video>` holds, as its track writes them: each value still, or its curve
/// [`GAIN_RATE`] points a second from the sound's first heard moment (`own(t)`: its parent's second then).
fn effects(n: &Node, parent: impl Fn(f64) -> f64, dur: f64) -> Vec<Effect> {
    n.children
        .iter()
        .filter(|c| c.kind == Kind::SoundEffect)
        .filter_map(|c| {
            let tag = c.str("effect")?;
            let k = crate::sound_effects::kind(&tag)?;
            let values = k
                .params
                .iter()
                .filter_map(|p| {
                    let level = match c.props.get(p.id)? {
                        Param::Fixed(Value::Num(v)) => Level::Still(*v),
                        _ if dur.is_finite() => Level::Curve(curve(
                            |t| c.num(p.id, At::from(parent(t)), p.default_value),
                            dur,
                        )),
                        _ => Level::Still(c.num(p.id, At::from(parent(0.0)), p.default_value)),
                    };
                    Some((p.id.to_owned(), level))
                })
                .collect();
            Some(Effect {
                kind: crate::sound_effects::camel(k.tag),
                values,
                choice: k.choice.and_then(|ch| c.str(ch.id)),
            })
        })
        .collect()
}

/// `level` from 0 to `dur`, [`GAIN_RATE`] points a second, without the points that lie on the line of their neighbours.
fn curve(level: impl Fn(f64) -> f64, dur: f64) -> Vec<(f64, f64)> {
    thin(samples(0.0, dur, level))
}

/// The points, without those that lie on the line of their neighbours, rounded to a ten-thousandth.
fn thin(p: Vec<(f64, f64)>) -> Vec<(f64, f64)> {
    let n = p.len().saturating_sub(1);
    let round = |v: f64| (v * 1e4).round() / 1e4;
    (0..=n)
        .filter(|&k| k == 0 || k == n || (p[k].1 - (p[k - 1].1 + p[k + 1].1) / 2.0).abs() >= 1e-4)
        .map(|k| (round(p[k].0), round(p[k].1)))
        .collect()
}

/// An element's file second from `at` (on the film's clock) for `dur` seconds: its own time (`Node::own_time`) on its
/// parent's clock [`GAIN_RATE`] times a second, a keyed speed on the film's pace integrated from one point to the next
/// rather than from its start each time. Empty when it lasts forever (nothing ends it).
fn time_map(n: &Node, clock: &Clock, at: f64, dur: f64) -> Vec<(f64, f64)> {
    if !dur.is_finite() {
        return vec![];
    }
    let parent = |t: f64| clock.parent(at + t);
    let start = n.num("start", 0.0, 0.0);
    match (n.props.get("speed"), &clock.time) {
        (Some(Param::Keys(keys)), Time::Shift(_))
            if !n.props.contains_key("time") && keys.iter().all(|k| k.live.is_none()) =>
        {
            let times = samples(0.0, dur, |t| t);
            let mut s =
                n.num("offset", 0.0, 0.0) + crate::eval::keys::integral(keys, start, parent(0.0));
            let mut points = vec![(0.0, s)];
            for w in times.windows(2) {
                s += crate::eval::keys::integral(keys, parent(w[0].0), parent(w[1].0));
                points.push((w[1].0, s));
            }
            thin(points)
        }
        _ => curve(|t| n.own_time(At::from(parent(t)), start), dur),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn track_in(body: &str) -> Track {
        let src = format!(
            "export default (\n  <Composition id=\"c\" width={{100}} height={{100}} fps={{30}} duration={{10}}>\n{body}\n  </Composition>\n);\n"
        );
        let out = crate::format::compile_parts(&src);
        let errors: Vec<_> = out
            .diagnostics
            .iter()
            .filter(|d| d.severity == crate::format::Severity::Error)
            .map(|d| d.message.clone())
            .collect();
        assert!(errors.is_empty(), "{errors:?}");
        track(out.comp.as_ref().expect("compiles"))
    }

    fn errors_of(body: &str) -> Vec<(&'static str, String)> {
        let src = format!(
            "export default (\n  <Composition id=\"c\" width={{100}} height={{100}} fps={{30}} duration={{10}}>\n{body}\n  </Composition>\n);\n"
        );
        crate::format::compile_parts(&src)
            .diagnostics
            .into_iter()
            .filter(|d| d.severity == crate::format::Severity::Error)
            .map(|d| (d.code, d.message))
            .collect()
    }

    #[test]
    fn a_sound_carries_its_effects_in_order_each_value_still_or_its_curve_from_its_start() {
        let t = track_in(
            r#"<Audio id="voice" src="v.wav" start={2}>
  <HighPass id="hp" frequency={[{ at: 0, value: 80 }, { at: 1, value: 200, ease: "linear" }]} slope={24} />
  <Eq id="air" shape="highShelf" frequency={8000} gain={3} />
  <Compressor id="c" threshold={-20} ratio={4} />
</Audio>
<Video id="clip" src="clip.mp4" w={100} h={100} duration={4}><DeHum id="hum" frequency={60} /></Video>"#,
        );
        let voice = t.sounds.iter().find(|s| s.id == "voice").unwrap();
        let kinds: Vec<_> = voice.effects.iter().map(|e| e.kind.as_str()).collect();
        assert_eq!(kinds, ["highPass", "eq", "compressor"]);
        // keyed on the sound's own clock: 0 is where it starts, two seconds into the film
        let Level::Curve(f) = &voice.effects[0].values["frequency"] else {
            panic!("a curve")
        };
        assert_eq!((f[0], *f.last().unwrap()), ((0.0, 80.0), (8.0, 200.0)));
        let mid = voice.effects[0].values["frequency"].at(0.5);
        assert!((mid - 140.0).abs() < 1.0, "{mid} {f:?}");
        assert_eq!(voice.effects[0].values["slope"], Level::Still(24.0));
        assert_eq!(voice.effects[1].choice.as_deref(), Some("highShelf"));
        // what is not written is left to the effect's default
        assert!(!voice.effects[2].values.contains_key("attack"));
        let clip = t.sounds.iter().find(|s| s.id == "clip").unwrap();
        assert_eq!(clip.effects[0].kind, "deHum");
        let json = serde_json::to_value(voice).unwrap();
        assert_eq!(
            json["effects"][2],
            serde_json::json!({ "kind": "compressor", "values": { "threshold": -20.0, "ratio": 4.0 } })
        );
    }

    #[test]
    fn an_element_heard_alone_plays_what_it_holds_where_the_film_has_it() {
        let comp = crate::format::compile_parts(
            r#"export default (
  <Composition id="c" width={100} height={100} fps={30} duration={10}>
    <Audio id="music" src="m.mp3" />
    <Part id="shot" start={2}>
      <Video id="clip" src="clip.mp4" w={100} h={100} />
      <Audio id="voice" src="v.wav" start={1} volume={0.5} />
    </Part>
    <Rect id="box" w={10} h={10} />
  </Composition>
);"#,
        )
        .comp
        .unwrap();
        let whole = track(&comp).sounds;
        let heard = |ids: &[&str]| track_of(&comp, ids).sounds;
        let film = |ids: &[&str]| -> Vec<Sound> {
            whole
                .iter()
                .filter(|s| ids.contains(&s.id.as_str()))
                .cloned()
                .collect()
        };
        assert_eq!(whole.len(), 3);
        assert_eq!(heard(&["music"]), film(&["music"]));
        assert_eq!(heard(&["shot/voice"]), film(&["shot/voice"]));
        assert_eq!(heard(&["shot"]), film(&["shot/clip", "shot/voice"]));
        assert_eq!(heard(&["box"]), []);
    }

    #[test]
    fn a_sound_with_a_room_says_how_long_it_rings_past_its_end() {
        let t = track_in(
            r#"<Audio id="dry" src="v.wav"><Compressor id="c" /></Audio>
<Audio id="small" src="v.wav"><Reverb id="r1" size={20} /></Audio>
<Audio id="large" src="v.wav"><Reverb id="r2" size={[{ at: 0, value: 20 }, { at: 1, value: 95 }]} predelay={50} /></Audio>"#,
        );
        let tail = |id: &str| t.sounds.iter().find(|s| s.id == id).unwrap().tail;
        assert_eq!(tail("dry"), 0.0);
        // a keyed size counts at its largest, and the room answers after its pre-delay
        assert!(
            tail("small") > 0.5 && tail("small") < tail("large"),
            "{} {}",
            tail("small"),
            tail("large")
        );
        let json = serde_json::to_value(t.sounds.iter().find(|s| s.id == "dry").unwrap()).unwrap();
        assert!(json.get("tail").is_none());
    }

    #[test]
    fn an_echo_rings_past_its_sound_until_its_repeats_are_80_db_down() {
        let t = track_in(
            r#"<Audio id="e" src="v.wav"><Echo id="x" time={500} feedback={50} /></Audio>
<Audio id="once" src="v.wav"><Echo id="y" time={500} feedback={0} /></Audio>"#,
        );
        let tail = |id: &str| t.sounds.iter().find(|s| s.id == id).unwrap().tail;
        // each repeat 6 dB down: 80 dB is some 13 repeats after the first
        assert!(
            (tail("e") - 0.5 * (1.0 + 1e-4f64.ln() / 0.5f64.ln())).abs() < 1e-9,
            "{}",
            tail("e")
        );
        assert_eq!(tail("once"), 0.5);
    }

    #[test]
    fn a_sound_effect_takes_only_its_own_values_in_their_range_and_only_inside_a_sound() {
        let codes = |body: &str| errors_of(body).into_iter().map(|e| e.0).collect::<Vec<_>>();
        assert_eq!(
            codes(r#"<HighPass id="hp" frequency={80} />"#),
            ["node-stage"]
        );
        assert_eq!(
            codes(r#"<Audio id="a" src="a.wav"><HighPass id="hp" ratio={4} /></Audio>"#),
            ["unknown-prop"]
        );
        assert_eq!(
            codes(r#"<Audio id="a" src="a.wav"><HighPass id="hp" frequency={5000} /></Audio>"#),
            ["out-of-range"]
        );
        assert_eq!(
            codes(r#"<Audio id="a" src="a.wav"><Eq id="e" shape="tilt" /></Audio>"#),
            ["out-of-range"]
        );
        assert_eq!(
            codes(
                r#"<Audio id="a" src="a.wav"><DeHum id="h" frequency={[{ at: 0, value: 50 }, { at: 1, value: 60 }]} /></Audio>"#
            ),
            ["not-keyable"]
        );
        assert!(
            !codes(r#"<Audio id="a" src="a.wav"><Rect id="r" w={10} h={10} /></Audio>"#).is_empty()
        );
        // a noise reduction works on the whole file before anything else: it comes first, with a model it knows
        assert_eq!(
            codes(r#"<Audio id="a" src="a.wav"><HighPass id="hp" /><Denoise id="d" /></Audio>"#),
            ["node-order"]
        );
        assert_eq!(
            codes(r#"<Audio id="a" src="a.wav"><Denoise id="d" model="krisp" /></Audio>"#),
            ["out-of-range"]
        );
        assert_eq!(
            codes(r#"<Audio id="a" src="a.wav"><Reverb id="r" model="rnnoise" /></Audio>"#),
            ["unknown-prop"]
        );
        assert!(
            codes(r#"<Audio id="a" src="a.wav"><Denoise id="d" model="rnnoise" reduce={24} /><Reverb id="r" mix={30} /></Audio>"#)
                .is_empty()
        );
    }

    #[test]
    fn a_sound_plays_from_its_start_until_the_composition_ends() {
        let t = track_in(
            r#"<Audio id="song" src="song.mp3" start={2} offset={1.5} volume={0.5} fadeIn={1} fadeOut={2} />"#,
        );
        assert_eq!(
            t.sounds,
            vec![Sound {
                id: "song".into(),
                src: "song.mp3".into(),
                at: 2.0,
                skip: 1.5,
                dur: 8.0,
                volume: Some(0.5),
                fade_in: Some(1.0),
                fade_out: Some(2.0),
                video: false,
                gain: vec![],
                map: vec![],
                pitch: None,
                effects: vec![],
                clock: Some(2.0),
                tail: 0.0,
            }]
        );
        let json = serde_json::to_value(&t).unwrap();
        assert_eq!(
            json["sounds"][0],
            serde_json::json!({ "id": "song", "src": "song.mp3", "at": 2.0, "in": 1.5, "dur": 8.0, "volume": 0.5, "fadeIn": 1.0, "fadeOut": 2.0, "clock": 2.0 })
        );
    }

    #[test]
    fn a_composition_says_what_is_done_to_its_mix() {
        let src = "export default (\n  <Composition id=\"c\" width={100} height={100} fps={30} duration={10} loudness={-14} loudnessGain={3.5} truePeak={-1}>\n    <Audio id=\"a\" src=\"a.wav\" />\n  </Composition>\n);\n";
        let out = crate::format::compile_parts(src);
        let t = track(out.comp.as_ref().expect("compiles"));
        assert_eq!(
            t.master,
            Master {
                loudness: Some(-14.0),
                gain: Some(3.5),
                true_peak: Some(-1.0)
            }
        );
        let v = serde_json::to_value(&t).unwrap();
        assert_eq!(
            v["master"],
            serde_json::json!({ "loudness": -14.0, "gain": 3.5, "truePeak": -1.0 })
        );
        // none written: nothing said
        assert!(
            serde_json::to_value(track_in(r#"<Audio id="a" src="a.wav" />"#))
                .unwrap()
                .get("master")
                .is_none()
        );
    }

    #[test]
    fn a_sound_plays_for_its_own_duration() {
        let t = track_in(r#"<Audio id="a" src="a.wav" start={1} duration={3} />"#);
        let s = &t.sounds[0];
        assert_eq!((s.at, s.skip, s.dur), (1.0, 0.0, 3.0));
    }

    #[test]
    fn a_group_places_and_cuts_what_it_holds() {
        // the group runs 3–5 s, its clock 1 s into what it holds: the sound starts at 3 − 1 + 0.5 = 2.5, before the
        // group does, so it is heard from 3 s, 0.5 s further into its file, for the group's 2 s
        let t = track_in(
            r#"<Part id="g" start={3} duration={2} offset={1}><Audio id="a" src="a.wav" start={0.5} fadeIn={1} /></Part>"#,
        );
        let s = &t.sounds[0];
        assert_eq!((s.at, s.skip, s.dur), (3.0, 0.5, 2.0));
        // half the fade in is cut off: the rest is the curve, from 0.5 to 1 over half a second
        assert_eq!(s.fade_in, None);
        assert_eq!(s.gain.first(), Some(&(0.0, 0.5)));
        assert!(s.gain.contains(&(0.5, 1.0)), "{:?}", s.gain);
        assert_eq!(s.gain.last(), Some(&(2.0, 1.0)));
    }

    #[test]
    fn a_keyed_volume_is_its_curve_on_its_own_clock() {
        let t = track_in(
            r#"<Part id="g" start={1}><Audio id="a" src="a.wav" volume={[{ at: 0, value: 0 }, { at: 2, value: 1 }]} /></Part>"#,
        );
        let s = &t.sounds[0];
        assert_eq!((s.at, s.dur, s.volume), (1.0, 9.0, None));
        // a straight line from 0 to 1 over 2 s, then flat: only its ends and its bend are kept
        assert_eq!(s.gain, vec![(0.0, 0.0), (2.0, 1.0), (9.0, 1.0)]);
        // where that clock's 0 is on the film, for keys written from film seconds
        assert_eq!(s.clock, Some(1.0));
        assert_eq!(
            track_in(r#"<Audio id="a" src="a.wav" start={1} />"#).sounds[0].clock,
            Some(1.0)
        );
    }

    #[test]
    fn what_is_off_muted_or_silent_is_not_heard() {
        let t = track_in(
            r#"<Audio id="off" src="a.wav" off />
<Audio id="muted" src="a.wav" muted />
<Audio id="silent" src="a.wav" volume={0} />
<Group id="g" muted><Audio id="in" src="a.wav" /></Group>
<Audio id="late" src="a.wav" start={12} />"#,
        );
        assert!(t.sounds.is_empty(), "{:?}", t.sounds);
    }

    #[test]
    fn while_one_is_solo_only_what_is_in_it_is_heard_each_at_its_own_speed() {
        let t = track_in(
            r#"<Part id="g" start={2} duration={4} solo>
  <Audio id="song" src="media/old.wav" start={1} offset={2} volume={0.4} fadeOut={0.2} />
  <Video id="footage" src="media/old.mp4" w={10} h={10} start={0.5} />
  <Audio id="mute" src="media/no.wav" muted />
  <Video id="fast" src="media/fast.mp4" w={10} h={10} speed={2} />
  <Audio id="held" src="media/held.wav" speed={0} />
</Part>
<Audio id="outside" src="media/no.wav" />"#,
        );
        let ids: Vec<_> = t.sounds.iter().map(|s| s.id.as_str()).collect();
        assert_eq!(ids, ["g/song", "g/footage", "g/fast", "g/held"]);
        let song = &t.sounds[0];
        assert_eq!(
            (song.at, song.dur, song.skip, song.volume),
            (3.0, 3.0, 2.0, Some(0.4))
        );
        let footage = &t.sounds[1];
        assert!(footage.video && footage.map.is_empty());
        assert_eq!((footage.at, footage.dur), (2.5, 3.5));
        // 4 s of the group at 2×: 8 s of its file
        assert_eq!(t.sounds[2].map, vec![(0.0, 0.0), (4.0, 8.0)]);
        // held: its file stands still, which the mixer leaves silent
        assert_eq!(t.sounds[3].map, vec![(0.0, 0.0), (4.0, 0.0)]);
    }

    #[test]
    fn a_track_s_clips_are_heard_and_a_muted_track_is_not() {
        let out = crate::format::compile_parts(
            r#"export default (
  <Composition id="c" timeline="tracks" width={100} height={100} duration={4}>
    <Track id="main">
      <Video id="clip" src="clip.mp4" w={100} h={100} start={0} duration={4} speed={2} />
    </Track>
    <Track id="music">
      <Audio id="song" src="song.mp3" start={0} duration={4} />
    </Track>
    <Track id="quiet" muted>
      <Audio id="hush" src="hush.mp3" start={0} duration={4} />
    </Track>
  </Composition>
);"#,
        );
        let t = track(out.comp.as_ref().expect("compiles"));
        let ids: Vec<_> = t.sounds.iter().map(|s| s.id.as_str()).collect();
        assert_eq!(ids, ["clip", "song"]);
        assert_eq!(t.sounds[0].map, vec![(0.0, 0.0), (4.0, 8.0)]);
        // a track switched off is not heard, and while one is solo only it is
        let heard = |src: &str| {
            let out = crate::format::compile_parts(src);
            let t = track(out.comp.as_ref().expect("compiles"));
            t.sounds.into_iter().map(|s| s.id).collect::<Vec<_>>()
        };
        let film = |music: &str| {
            format!(
                "export default (\n  <Composition id=\"c\" timeline=\"tracks\" width={{100}} height={{100}} duration={{4}}>\n    <Track id=\"main\"><Audio id=\"a\" src=\"a.wav\" start={{0}} duration={{4}} /></Track>\n    <Track id=\"music\"{music}><Audio id=\"bgm\" src=\"b.wav\" start={{0}} duration={{4}} /></Track>\n  </Composition>\n);"
            )
        };
        assert_eq!(heard(&film(" off")), ["a"]);
        assert_eq!(heard(&film(" solo")), ["bgm"]);
    }

    #[test]
    fn a_track_s_volume_scales_each_sound_on_it_still_or_keyed() {
        let out = crate::format::compile_parts(
            r#"export default (
  <Composition id="c" timeline="tracks" width={100} height={100} duration={4}>
    <Track id="main" volume={0.5}>
      <Audio id="still" src="a.wav" start={0} duration={2} volume={0.8} />
      <Part id="g" start={2} duration={2}>
        <Video id="keyed" src="v.mp4" w={100} h={100} volume={[{ at: 0, value: 0 }, { at: 2, value: 1, ease: "linear" }]} />
      </Part>
    </Track>
    <Track id="music" volume={1}>
      <Audio id="song" src="song.mp3" start={0} duration={4} />
    </Track>
    <Track id="gone" volume={0}>
      <Audio id="hush" src="hush.mp3" start={0} duration={4} />
    </Track>
  </Composition>
);"#,
        );
        let errors: Vec<_> = out
            .diagnostics
            .iter()
            .filter(|d| d.severity == crate::format::Severity::Error)
            .map(|d| d.message.clone())
            .collect();
        assert!(errors.is_empty(), "{errors:?}");
        let t = track(out.comp.as_ref().expect("compiles"));
        let of = |id: &str| t.sounds.iter().find(|s| s.id == id);
        assert_eq!(of("still").unwrap().volume, Some(0.4));
        // a keyed volume keeps its shape, at half its level
        let keyed = of("g/keyed").unwrap();
        assert_eq!(keyed.gain.first().map(|p| p.1), Some(0.0));
        assert!(
            (keyed.gain.last().unwrap().1 - 0.5).abs() < 1e-9,
            "{:?}",
            keyed.gain
        );
        // 1 is as its clips have it; 0 is not heard at all
        assert_eq!(of("song").unwrap().volume, None);
        assert!(of("hush").is_none());
    }

    #[test]
    fn a_sound_on_a_faster_clock_plays_along_its_map() {
        // the group runs at 2 from 1 s: its sound reads its file twice as fast, from where the group starts
        let t = track_in(
            r#"<Part id="g" start={1} duration={4} speed={2}><Audio id="fast" src="a.wav" offset={0.5} /></Part>
<Part id="half" speed={0.5}><Part id="inner" start={2}><Audio id="slow" src="a.wav" /></Part></Part>"#,
        );
        let fast = &t.sounds[0];
        assert_eq!((fast.at, fast.dur, fast.skip), (1.0, 4.0, 0.5));
        assert_eq!(fast.map, vec![(0.0, 0.5), (4.0, 8.5)]);
        // the inner group starts at 2 on a clock at half speed: 4 s into the film, its sound then at half speed
        let slow = &t.sounds[1];
        assert!((slow.at - 4.0).abs() < 1e-9, "{}", slow.at);
        assert_eq!(slow.map.first(), Some(&(0.0, 0.0)));
        assert_eq!(slow.map.last(), Some(&(6.0, 3.0)));
    }

    #[test]
    fn a_video_s_own_sound_is_heard_unless_it_is_muted() {
        let t = track_in(
            r#"<Part id="g" duration={8}><Video id="clip" src="clip.mp4" w={100} h={100} offset={1} speed={0.5} pitch="shift" /></Part>
<Video id="quiet" src="clip.mp4" w={100} h={100} muted />"#,
        );
        assert_eq!(t.sounds.len(), 1, "{:?}", t.sounds);
        let s = &t.sounds[0];
        assert!(s.video);
        assert_eq!((s.id.as_str(), s.dur, s.skip), ("g/clip", 8.0, 1.0));
        assert_eq!(s.map, vec![(0.0, 1.0), (8.0, 5.0)]);
        assert_eq!(s.pitch.as_deref(), Some("shift"));
        assert_eq!(
            serde_json::to_value(s).unwrap()["video"],
            serde_json::json!(true)
        );
    }

    #[test]
    fn a_video_s_own_sound_takes_its_volume_and_fades_as_a_sound_does() {
        let t = track_in(
            r#"<Video id="v" src="clip.mp4" w={100} h={100} duration={6} volume={0.4} fadeIn={1} fadeOut={2} />
<Audio id="a" src="clip.mp4" duration={6} volume={0.4} fadeIn={1} fadeOut={2} />
<Video id="k" src="clip.mp4" w={100} h={100} duration={6} volume={[{ at: 0, value: 0 }, { at: 2, value: 1, ease: "linear" }]} />
<Audio id="j" src="clip.mp4" duration={6} volume={[{ at: 0, value: 0 }, { at: 2, value: 1, ease: "linear" }]} />"#,
        );
        assert_eq!(t.sounds.len(), 4, "{:?}", t.sounds);
        let level = |s: &Sound| (s.volume, s.fade_in, s.fade_out, s.gain.clone());
        assert_eq!(level(&t.sounds[0]), level(&t.sounds[1]));
        assert_eq!(level(&t.sounds[2]), level(&t.sounds[3]));
        assert!(!t.sounds[2].gain.is_empty());
    }

    #[test]
    fn a_sound_at_a_speed_of_its_own_plays_along_its_time_map() {
        let t = track_in(
            r#"<Audio id="fast" src="a.wav" start={1} offset={0.5} speed={2} pitch="shift" />
<Part id="g" duration={4}><Audio id="ramp" src="a.wav" speed={[{ at: 0, value: 1 }, { at: 2, value: 3, ease: "linear" }, { at: 3, value: 0, ease: "hold" }]} /></Part>"#,
        );
        let fast = &t.sounds[0];
        assert_eq!(fast.map, vec![(0.0, 0.5), (9.0, 18.5)]);
        assert_eq!((fast.skip, fast.pitch.as_deref()), (0.5, Some("shift")));
        let ramp = &t.sounds[1];
        // along the straight lines between its points
        let at = |t: f64| {
            let k = ramp
                .map
                .partition_point(|p| p.0 <= t)
                .clamp(1, ramp.map.len() - 1);
            let ((a, sa), (b, sb)) = (ramp.map[k - 1], ramp.map[k]);
            sa + (sb - sa) * (t - a) / (b - a)
        };
        // 1 to 3 over 2 s: 4 s of file; then 3 for a second; then held at 0
        assert!((at(2.0) - 4.0).abs() < 1e-3, "{}", at(2.0));
        assert!((at(3.0) - 7.0).abs() < 1e-3, "{}", at(3.0));
        assert_eq!(ramp.map.last(), Some(&(4.0, 7.0)));
        assert_eq!(ramp.pitch, None);
    }
}
