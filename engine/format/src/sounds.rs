//! A TSX composition's sound track: each `<Audio>` placed on the film's clock, as the mixer takes it
//! (engine/src/mix.rs `Sound`, core/types.ts `Sound`), so an export of a TSX composition carries its sound
//! (docs/decisions/web.md, section 10, row 9). The TSX `<Video>` carries no sound of its own: a video's sound is an
//! `<Audio>` of its file beside it (engine/convert-core.ts `sounds`).
//!
//! On the way down each group's own time is applied as it is drawn: nothing outside [start, start + duration), its
//! children's clock moved by `start` and `offset`. A sound plays from its `start` on its parent's clock, `offset`
//! seconds into its file, until its file ends or a group (or the composition) ends; cut at the front, it is heard from
//! further in. Its volume is read on its parent's clock: a still one is its `volume`, a keyed or worked-out one its
//! curve sampled [`GAIN_RATE`] times a second and joined by straight lines (core/sound-track.ts `volumeEnvelope`).
//!
//! An `<Audio>` at another speed of its own (`speed`, keyed or not, or a `time` remap) plays its file along a time map
//! (docs/decisions/media.md#speed): its file's second sampled [`GAIN_RATE`] times a second as `Node::own_time` works
//! it out (a keyed speed integrated stretch by stretch), joined by straight lines, so the mixer reads no curve of its
//! own (engine/src/mix.rs `Stretch`); its `pitch` says whether it keeps its pitch. A sound inside a group whose clock
//! runs at another speed is not heard yet: its map would be the group's on top of its own. Those are named in
//! [`Track::unheard`], so a host can say so.

use serde::Serialize;

use crate::format::{At, Comp, Kind, Node, Param, Value};

/// Points a second of a keyed volume's curve.
pub const GAIN_RATE: f64 = 60.0;

/// One sound of the film, in seconds: placed at `at`, from `in` seconds into its file, for at most `dur`.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Sound {
    /// the `<Audio>` element it is
    pub id: String,
    pub src: String,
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
}

fn is_zero(v: &f64) -> bool {
    *v == 0.0
}

/// The composition's sounds, and the `<Audio>` elements not heard (by id) because their clock runs at another speed.
#[derive(Debug, Default, Serialize)]
pub struct Track {
    pub sounds: Vec<Sound>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub unheard: Vec<String>,
}

/// A clock on the way down: an element's parent time τ is the film's `τ + zero`, and it plays only inside the film's
/// [lo, hi).
#[derive(Clone, Copy)]
struct Clock {
    zero: f64,
    lo: f64,
    hi: f64,
}

/// The composition's sound track.
pub fn track(c: &Comp) -> Track {
    let mut out = Track::default();
    walk(
        &c.nodes,
        Clock {
            zero: 0.0,
            lo: 0.0,
            hi: c.duration,
        },
        true,
        &mut out,
    );
    out
}

/// Whether it is never drawn nor heard: `when` written as 0 (an element switched off, `off`, is given that).
fn off(n: &Node) -> bool {
    matches!(n.props.get("when"), Some(Param::Fixed(Value::Num(v))) if *v == 0.0)
}

fn walk(nodes: &[Node], clock: Clock, heard: bool, out: &mut Track) {
    for n in nodes {
        if off(n) {
            continue;
        }
        match n.kind {
            Kind::Audio if !heard => out.unheard.push(n.id.clone()),
            Kind::Audio => out.sounds.extend(sound(n, clock)),
            Kind::Group => {
                let start = n.num("start", 0.0, 0.0);
                let duration = n.num("duration", 0.0, f64::INFINITY);
                let begin = clock.zero + start;
                let inner = Clock {
                    zero: begin - n.num("offset", 0.0, 0.0),
                    lo: clock.lo.max(begin),
                    hi: clock.hi.min(begin + duration),
                };
                if inner.lo >= inner.hi {
                    continue;
                }
                walk(&n.children, inner, heard && n.same_speed(), out);
            }
            _ => walk(&n.children, clock, heard, out),
        }
    }
}

/// An `<Audio>`'s sound on the film's clock, none when it plays outside it, has no file or is silent throughout.
fn sound(n: &Node, clock: Clock) -> Option<Sound> {
    let src = n.str("src").filter(|s| !s.is_empty())?;
    let begin = clock.zero + n.num("start", 0.0, 0.0);
    let at = begin.max(clock.lo);
    // it plays for its own `duration`, or to the end of what it is in
    let hi = clock.hi.min(begin + n.num("duration", 0.0, f64::INFINITY));
    if at >= hi {
        return None;
    }
    let cut = at - begin;
    let dur = hi - at;
    let positive = |k: &str| Some(n.num(k, 0.0, 0.0)).filter(|v| *v > 0.0);
    let (fade_in, fade_out) = (positive("fadeIn"), positive("fadeOut"));
    let mut s = Sound {
        id: n.id.clone(),
        src,
        at,
        skip: n.num("offset", 0.0, 0.0).max(0.0) + cut,
        dur,
        volume: None,
        fade_in: fade_in.filter(|_| cut == 0.0),
        fade_out,
        gain: vec![],
        map: vec![],
        pitch: None,
    };
    if !n.same_speed() {
        s.map = time_map(n, clock, at, dur);
        s.skip = s.map.first()?.1;
        s.pitch = n.str("pitch").filter(|p| p == "shift");
    }
    // a fade in that a cut at the front leaves part of is part of the curve, as is a volume that changes
    let partial_fade = fade_in.filter(|f| cut > 0.0 && cut < *f);
    let still = match n.props.get("volume") {
        None => Some(1.0),
        Some(Param::Fixed(Value::Num(v))) => Some(*v),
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
                let v = n.num("volume", At::from(at + t - clock.zero), 1.0).max(0.0);
                v * partial_fade.map_or(1.0, |f| ((cut + t) / f).min(1.0))
            };
            s.gain = curve(level, dur);
            if s.gain.iter().all(|&(_, v)| v == 0.0) {
                return None;
            }
        }
    }
    Some(s)
}

/// `level` from 0 to `dur`, [`GAIN_RATE`] points a second, without the points that lie on the line of their neighbours.
fn curve(level: impl Fn(f64) -> f64, dur: f64) -> Vec<(f64, f64)> {
    let n = (dur * GAIN_RATE).ceil().max(1.0) as usize;
    let at = |k: usize| (k as f64 / GAIN_RATE).min(dur);
    thin((0..=n).map(|k| (at(k), level(at(k)))).collect())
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

/// An `<Audio>`'s file second from `at` (on the film's clock) for `dur` seconds: its own time (`Node::own_time`)
/// [`GAIN_RATE`] times a second, a keyed speed integrated from one point to the next rather than from its start each
/// time. Empty when it lasts forever (nothing ends it).
fn time_map(n: &Node, clock: Clock, at: f64, dur: f64) -> Vec<(f64, f64)> {
    if !dur.is_finite() {
        return vec![];
    }
    let parent = |t: f64| at + t - clock.zero;
    let start = n.num("start", 0.0, 0.0);
    let steps = (dur * GAIN_RATE).ceil().max(1.0) as usize;
    let time = |k: usize| (k as f64 / GAIN_RATE).min(dur);
    match n.props.get("speed") {
        Some(Param::Keys(keys))
            if !n.props.contains_key("time") && keys.iter().all(|k| k.live.is_none()) =>
        {
            let mut s =
                n.num("offset", 0.0, 0.0) + crate::eval::keys::integral(keys, start, parent(0.0));
            let mut points = vec![(0.0, s)];
            for k in 1..=steps {
                s += crate::eval::keys::integral(keys, parent(time(k - 1)), parent(time(k)));
                points.push((time(k), s));
            }
            thin(points)
        }
        _ => curve(|t| n.own_time(At::from(parent(t)), start), dur),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn track_of(body: &str) -> Track {
        let src = format!(
            "export default (\n  <Composition id=\"c\" width={{100}} height={{100}} fps={{30}} duration={{10}}>\n{body}\n  </Composition>\n);\n"
        );
        let out = crate::format::compile(&src);
        let errors: Vec<_> = out
            .diagnostics
            .iter()
            .filter(|d| d.severity == crate::format::Severity::Error)
            .map(|d| d.message.clone())
            .collect();
        assert!(errors.is_empty(), "{errors:?}");
        track(out.comp.as_ref().expect("compiles"))
    }

    #[test]
    fn a_sound_plays_from_its_start_until_the_composition_ends() {
        let t = track_of(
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
                gain: vec![],
                map: vec![],
                pitch: None,
            }]
        );
        let json = serde_json::to_value(&t).unwrap();
        assert_eq!(
            json["sounds"][0],
            serde_json::json!({ "id": "song", "src": "song.mp3", "at": 2.0, "in": 1.5, "dur": 8.0, "volume": 0.5, "fadeIn": 1.0, "fadeOut": 2.0 })
        );
    }

    #[test]
    fn a_sound_plays_for_its_own_duration() {
        let t = track_of(r#"<Audio id="a" src="a.wav" start={1} duration={3} />"#);
        let s = &t.sounds[0];
        assert_eq!((s.at, s.skip, s.dur), (1.0, 0.0, 3.0));
    }

    #[test]
    fn a_group_places_and_cuts_what_it_holds() {
        // the group runs 3–5 s, its clock 1 s into what it holds: the sound starts at 3 − 1 + 0.5 = 2.5, before the
        // group does, so it is heard from 3 s, 0.5 s further into its file, for the group's 2 s
        let t = track_of(
            r#"<Group id="g" start={3} duration={2} offset={1}><Audio id="a" src="a.wav" start={0.5} fadeIn={1} /></Group>"#,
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
    fn a_keyed_volume_is_its_curve_on_the_parents_clock() {
        let t = track_of(
            r#"<Group id="g" start={1}><Audio id="a" src="a.wav" volume={[{ at: 0, value: 0 }, { at: 2, value: 1 }]} /></Group>"#,
        );
        let s = &t.sounds[0];
        assert_eq!((s.at, s.dur, s.volume), (1.0, 9.0, None));
        // a straight line from 0 to 1 over 2 s, then flat: only its ends and its bend are kept
        assert_eq!(s.gain, vec![(0.0, 0.0), (2.0, 1.0), (9.0, 1.0)]);
    }

    #[test]
    fn what_is_off_muted_or_silent_is_not_heard() {
        let t = track_of(
            r#"<Audio id="off" src="a.wav" off />
<Audio id="muted" src="a.wav" muted />
<Audio id="silent" src="a.wav" volume={0} />
<Group id="g" muted><Audio id="in" src="a.wav" /></Group>
<Audio id="late" src="a.wav" start={12} />"#,
        );
        assert!(t.sounds.is_empty(), "{:?}", t.sounds);
    }

    #[test]
    fn a_sound_on_a_faster_clock_is_named_not_heard() {
        let t = track_of(
            r#"<Group id="g" speed={2}><Audio id="fast" src="a.wav" /></Group>
<Audio id="plain" src="a.wav" />"#,
        );
        assert_eq!(t.unheard, vec!["fast".to_string()]);
        assert_eq!(t.sounds.len(), 1);
    }

    #[test]
    fn a_sound_at_a_speed_of_its_own_plays_along_its_time_map() {
        let t = track_of(
            r#"<Audio id="fast" src="a.wav" start={1} offset={0.5} speed={2} pitch="shift" />
<Group id="g" duration={4}><Audio id="ramp" src="a.wav" speed={[{ at: 0, value: 1 }, { at: 2, value: 3, ease: "linear" }, { at: 3, value: 0, ease: "hold" }]} /></Group>"#,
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
