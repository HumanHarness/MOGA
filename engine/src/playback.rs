//! Playing a composition against a clock (docs/decisions/media.md#preview): where the film is at each draw, and the
//! clips it is about to show read ahead. The Studio's native stage (`studio/ext/moga-native/src/stage.rs`) and
//! `moga-play` both play through [`Playback`], so a preview and the benchmark that measures it keep one rule for
//! the clock, for cueing a play and for reading cuts ahead.
//!
//! A host owns its display clock and the drawing; it hands [`Playback::now`] the time on that clock and draws the
//! frame at the time it answers. Exact playing (a layer composition's preview, #1534) also hands it the film frame
//! drawn last, so the film falls behind the clock rather than skip a frame.

use std::time::Duration;

use crate::Painter;
use crate::format::Comp;
use crate::time::Rate;

/// How far ahead, in seconds, the clips a film will show are read: more than a seek takes (up to about 250 ms with
/// Media Foundation). [`Playback::read_ahead`] samples [`crate::media::PREROLL_STEPS`] times this far apart.
pub const PREROLL: f64 = 0.5;

/// Where the film is at a draw ([`Playback::now`]).
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Now {
    /// The film's time, in seconds: where paused, or where playing has got to on the clock (held back by exact
    /// playing). A host that draws whole frames draws the one [`frame_start`] gives.
    pub t: f64,
    /// Exact playing is behind the clock at this draw: the frame after the one drawn last is still being waited for.
    pub behind: bool,
    /// Playing reached the end at this draw and stopped there.
    pub ended: bool,
    /// A looping play went round since the draw before.
    pub wrapped: bool,
}

/// The clock of one play, and whether its clips were cued.
#[derive(Debug, Default)]
pub struct Playback {
    /// the time shown while paused, and where playing started from
    from: f64,
    playing: bool,
    /// when playing started, on the host's clock: set by the first draw playing
    started: Option<Duration>,
    /// whether the clips of the first half second were cued since the last play
    cued: bool,
    /// plays round from the end to the start, never stopping
    looping: bool,
    /// the times round a looping play had gone at the draw before
    laps: u64,
}

impl Playback {
    /// A play that stops at the end of the film.
    pub fn new() -> Self {
        Self::default()
    }

    /// A play that goes round from the end to the start, never stopping (`moga-play`).
    pub fn looping() -> Self {
        Self {
            looping: true,
            ..Self::default()
        }
    }

    /// Shows `t` (seconds) while paused; playing, plays on from it.
    pub fn seek(&mut self, t: f64) {
        self.from = t.max(0.0);
        self.started = None;
    }

    /// Plays from where the play started again, with its clips cued again (a play asked while playing).
    pub fn restart(&mut self) {
        self.started = None;
        self.cued = false;
    }

    /// Cues the clips again before the next frame, the clock left as it is (a new source loaded).
    pub fn cue_again(&mut self) {
        self.cued = false;
    }

    /// Plays or pauses. Whether that changed anything.
    pub fn set_playing(&mut self, playing: bool) -> bool {
        if playing == self.playing {
            return false;
        }
        self.playing = playing;
        self.started = None;
        self.cued = false;
        true
    }

    pub fn playing(&self) -> bool {
        self.playing
    }

    /// The time shown while paused, and where playing started from.
    pub fn from(&self) -> f64 {
        self.from
    }

    /// When the play started on the host's clock, once a draw has started it.
    pub fn started(&self) -> Option<Duration> {
        self.started
    }

    /// Where the film is at `clock` on the host's clock, in a film of `duration` seconds. `exact` is the film frame
    /// drawn last and the film's rate when the film is played exact: it then falls behind the clock rather than skip
    /// the frame after that one ([`exact`]).
    pub fn now(&mut self, clock: Duration, duration: f64, exact: Option<(i64, Rate)>) -> Now {
        let mut now = Now {
            t: self.from.clamp(0.0, duration),
            behind: false,
            ended: false,
            wrapped: false,
        };
        if !self.playing {
            return now;
        }
        let started = *self.started.get_or_insert(clock);
        let mut t = self.from + clock.saturating_sub(started).as_secs_f64();
        if self.looping {
            let length = duration.max(1e-3);
            let laps = (t / length).floor() as u64;
            now.wrapped = laps > self.laps;
            self.laps = laps;
            now.t = t % length;
            return now;
        }
        if let Some((last, rate)) = exact {
            let (held, lag) = self::exact(t, last, rate);
            now.behind = lag > 0.0;
            if now.behind {
                self.started = Some(started + Duration::from_secs_f64(lag));
                t = held;
            }
        }
        now.t = t;
        if t >= duration {
            self.playing = false;
            self.started = None;
            self.from = duration;
            now.ended = true;
        }
        now
    }

    /// Before the first frame of a play, as a player cues its playhead: the clips the film shows from `t` until
    /// [`PREROLL`] after it opened and their first frames decoded, waiting until `until` at most
    /// ([`Painter::cue`]). None when this play was cued already; else whether everything came in time.
    pub fn cue(
        &mut self,
        painter: &mut Painter,
        comp: &Comp,
        t: f64,
        until: crate::clock::Instant,
    ) -> Option<bool> {
        if self.cued {
            return None;
        }
        self.cued = true;
        Some(painter.cue(t, PREROLL, until, |p, s| comp.frame_lay(s, &mut *p)))
    }

    /// Reads ahead the clips of the cuts the film shows in the next [`crate::media::PREROLL_STEPS`] × [`PREROLL`]
    /// seconds after `t`, so a cut waits on nothing ([`Painter::preroll_from`]). A play that stops reads nothing past
    /// the end; a looping one reads on from the start.
    pub fn read_ahead(&self, painter: &mut Painter, comp: &Comp, t: f64) {
        for step in 1..=crate::media::PREROLL_STEPS {
            let lead = PREROLL * step as f64;
            let at = if self.looping {
                if lead >= comp.duration {
                    break;
                }
                (t + lead) % comp.duration
            } else {
                if t + lead >= comp.duration {
                    break;
                }
                t + lead
            };
            let soon = comp.frame_lay(at, &mut *painter);
            painter.preroll_from(t, at, &soon, |p, s| comp.frame_lay(s, &mut *p));
        }
    }
}

/// The start of the frame that holds `t`, at `fps`. A frame's own start counts as in it, though `t * fps` comes out a
/// hair under its number (123 / 30 * 30 is 122.99999…): exact playing clamps `t` to a frame's start, and without the
/// allowance it drew the frame before again forever, as `render` takes film frames with the same allowance.
pub fn frame_start(t: f64, fps: f64) -> f64 {
    (t * fps + 1e-6).floor() / fps
}

/// Exact playing's time, and how far the clock ran ahead of the film: `t` on the clock, `last` the film frame last
/// drawn. The frame after `last` is drawn whenever the clock is in it, however late in its span the display asks for
/// it (a host asks at its start, and the frame comes a few milliseconds after); only a clock already past it would
/// skip it, so the film is held at its start and falls behind by the rest. Holding it whenever the clock was past its
/// start moved the film's start on by each frame's lateness, every frame: it played at about three quarters speed.
pub fn exact(t: f64, last: i64, rate: Rate) -> (f64, f64) {
    let per = rate.den as f64 / rate.num.max(1) as f64;
    let next = (last + 1) as f64 * per;
    if (t / per + 1e-6).floor() as i64 > last + 1 {
        (next, t - next)
    } else {
        (t, 0.0)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const R30: Rate = Rate { num: 30, den: 1 };

    fn secs(s: f64) -> Duration {
        Duration::from_secs_f64(s)
    }

    #[test]
    fn a_frames_start_is_in_that_frame() {
        for f in 0..3000 {
            let t = f as f64 / 30.0;
            assert_eq!((frame_start(t, 30.0) * 30.0).round() as i64, f, "frame {f}");
        }
    }

    /// Exact playing keeps the clock's pace when each frame comes late in its span, and falls behind only when a frame
    /// takes longer than one.
    #[test]
    fn exact_playing_falls_behind_only_for_a_frame_slower_than_one() {
        let run = |late: f64| {
            // the clock when each frame is drawn: asked at the next frame's start, drawn `late` seconds after
            let (mut start, mut last, mut behind) = (0.0, 0_i64, 0);
            let mut clock = 0.0_f64;
            for _ in 0..300 {
                let next = (last + 1) as f64 / 30.0 + start;
                clock = clock.max(next) + late;
                let (t, lag) = exact(clock - start, last, R30);
                start += lag;
                behind += (lag > 0.0) as i32;
                last = (t * 30.0 + 1e-6).floor() as i64;
            }
            (last, clock, behind)
        };
        // 12 ms late each frame: still 300 frames in 10 s, never behind
        let (last, clock, behind) = run(0.012);
        assert_eq!(last, 300);
        assert!((clock - 10.012).abs() < 1e-9, "{clock}");
        assert_eq!(behind, 0);
        // 50 ms a frame: every frame drawn, each behind the clock
        let (last, clock, behind) = run(0.05);
        assert_eq!(last, 300);
        assert!(clock > 14.0, "{clock}");
        assert_eq!(behind, 300);
    }

    #[test]
    fn paused_shows_the_time_sought_within_the_film() {
        let mut p = Playback::new();
        p.seek(3.0);
        assert_eq!(p.now(secs(10.0), 2.0, None).t, 2.0);
        p.seek(-1.0);
        assert_eq!(p.now(secs(10.0), 2.0, None).t, 0.0);
    }

    #[test]
    fn playing_runs_from_the_first_draw_and_stops_at_the_end() {
        let mut p = Playback::new();
        p.seek(1.0);
        assert!(p.set_playing(true));
        assert!(!p.set_playing(true));
        assert_eq!(p.now(secs(5.0), 4.0, None).t, 1.0);
        assert!((p.now(secs(6.5), 4.0, None).t - 2.5).abs() < 1e-9);
        let end = p.now(secs(8.0), 4.0, None);
        assert!(end.ended && !p.playing());
        assert_eq!(p.from(), 4.0);
        assert_eq!(p.now(secs(9.0), 4.0, None).t, 4.0);
    }

    #[test]
    fn a_seek_while_playing_plays_on_from_there() {
        let mut p = Playback::new();
        p.set_playing(true);
        p.now(secs(1.0), 10.0, None);
        p.seek(5.0);
        assert_eq!(p.now(secs(3.0), 10.0, None).t, 5.0);
        assert!((p.now(secs(3.5), 10.0, None).t - 5.5).abs() < 1e-9);
    }

    #[test]
    fn exact_playing_moves_the_start_on_by_its_lag() {
        let mut p = Playback::new();
        p.set_playing(true);
        p.now(secs(0.0), 10.0, Some((-1, R30)));
        // frame 0 drawn, and the clock already 2.5 frames on: held at frame 1's start, behind
        let now = p.now(secs(2.5 / 30.0), 10.0, Some((0, R30)));
        assert!(now.behind);
        assert!((now.t - 1.0 / 30.0).abs() < 1e-9);
        // the clock was moved on, so the same draw again is not behind
        let again = p.now(secs(2.5 / 30.0), 10.0, Some((1, R30)));
        assert!(!again.behind);
        assert!((again.t - 1.0 / 30.0).abs() < 1e-9);
    }

    #[test]
    fn a_looping_play_goes_round_and_says_when() {
        let mut p = Playback::looping();
        p.set_playing(true);
        assert!(!p.now(secs(0.0), 2.0, None).wrapped);
        let late = p.now(secs(1.5), 2.0, None);
        assert!(!late.wrapped && (late.t - 1.5).abs() < 1e-9);
        let round = p.now(secs(2.25), 2.0, None);
        assert!(round.wrapped && !round.ended && p.playing());
        assert!((round.t - 0.25).abs() < 1e-9);
        assert!(!p.now(secs(2.5), 2.0, None).wrapped);
    }

    #[test]
    fn a_play_is_cued_once_until_it_starts_again() {
        let mut p = Playback::new();
        let mut painter = Painter::new(false);
        let comp = crate::format::compile(
            r#"export default (<Composition id="c" width={10} height={10} fps={30} duration={1}></Composition>);"#,
        )
        .comp
        .unwrap();
        let until = crate::clock::Instant::now();
        assert_eq!(p.cue(&mut painter, &comp, 0.0, until), Some(true));
        assert_eq!(p.cue(&mut painter, &comp, 0.0, until), None);
        p.restart();
        assert_eq!(p.cue(&mut painter, &comp, 0.0, until), Some(true));
        p.set_playing(true);
        assert_eq!(p.cue(&mut painter, &comp, 0.0, until), Some(true));
    }
}
