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

/// How far the film moves, in seconds, before [`Playback::read_ahead`] samples one of its times ahead again: a cut
/// sampled that late is still read from its first frame ([`Painter::preroll_from`]), and still more than a seek ahead
/// of being shown (each time ahead is at least [`PREROLL`] − this).
pub const READ_EVERY: f64 = PREROLL / 4.0;

/// How fast exact playing's pace follows what it aims at, in seconds (EffectCraft's `PACE_TAU`): over about half a
/// second, so one slow frame barely moves it and a heavy stretch slows the film within a few frames' notice.
pub const PACE_TAU: f64 = 0.5;

/// The slowest exact playing is paced, as a fraction of the film's rate: below that it holds frame by frame instead.
pub const MIN_PACE: f64 = 1.0 / 8.0;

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
    /// Exact playing runs slower than the film's rate at this draw ([`Playback::aim_pace`]): its sound cannot follow.
    pub slowed: bool,
}

/// The clock of one play, and whether its clips were cued.
#[derive(Debug, Default)]
pub struct Playback {
    /// the time shown while paused, and where playing started from
    from: f64,
    playing: bool,
    /// when playing started, on the host's clock: set by the first draw playing
    started: Option<Duration>,
    /// Latest accepted display prediction within this play, independent of card corrections.
    target: Option<Duration>,
    /// whether the clips of the first half second were cued since the last play
    cued: bool,
    /// plays round from the end to the start, never stopping
    looping: bool,
    /// the times round a looping play had gone at the draw before
    laps: u64,
    /// exact playing's last draw: the clock and the film's time then, from which the film runs on at `pace`
    paced: Option<(Duration, f64)>,
    /// the last draw while playing, as `paced`: where exact playing takes over from
    drawn: Option<(Duration, f64)>,
    /// how fast exact playing's film runs, as a fraction of its rate (0 is not yet set: the full rate)
    pace: f64,
    /// the pace the host's frames ahead allow ([`Playback::aim_pace`]; 0 is not yet set: the full rate)
    aim: f64,
    /// the film's time at which each time ahead ([`Playback::read_ahead`]) was sampled last, since the play started
    read: [Option<f64>; crate::media::PREROLL_STEPS],
    /// the time ahead [`Playback::read_ahead`] looks at first next
    turn: usize,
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

    fn reset_clock(&mut self) {
        self.started = None;
        self.target = None;
        self.laps = 0;
        self.paced = None;
        self.drawn = None;
    }

    /// Shows `t` (seconds) while paused; playing, plays on from it.
    pub fn seek(&mut self, t: f64) {
        self.from = t.max(0.0);
        self.reset_clock();
        self.read = Default::default();
    }

    /// Plays from where the play started again, with its clips cued again (a play asked while playing).
    pub fn restart(&mut self) {
        self.reset_clock();
        self.cued = false;
        self.read = Default::default();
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
        self.reset_clock();
        // a new play starts at the pace its frames allowed last, rather than catch up to it over half a second of
        // holds
        self.pace = self.aim;
        self.cued = false;
        self.read = Default::default();
        true
    }

    /// The pace exact playing aims at, as a fraction of the film's rate: what the frames ahead allow ([`FrameCosts::aim`]).
    /// The film's pace follows it over [`PACE_TAU`].
    pub fn aim_pace(&mut self, aim: f64) {
        self.aim = aim.clamp(MIN_PACE, 1.0);
    }

    /// How fast exact playing's film runs, as a fraction of its rate.
    pub fn pace(&self) -> f64 {
        if self.pace > 0.0 { self.pace } else { 1.0 }
    }

    /// Plays on a clock outside the host's, while playing in real time: the film is at `t` at `clock` on the host's
    /// clock, by that one (the sound card's, which the sound plays by: #2227). The next [`Self::now`] at `clock`
    /// answers `t` for a new target (old or repeated predictions are ignored), and if that clock stops telling, the host's runs on from it. Exact playing keeps its own pace.
    pub fn follow(&mut self, clock: Duration, t: f64) {
        if !self.playing || self.paced.is_some() || self.target.is_some_and(|last| clock <= last) {
            return;
        }
        let ahead = t - self.from;
        self.started = Some(if ahead >= 0.0 {
            clock.saturating_sub(Duration::from_secs_f64(ahead))
        } else {
            clock + Duration::from_secs_f64(-ahead)
        });
        // a draw before that was placed by the clock as it was
        self.drawn = Some((clock, t));
    }

    /// When on the host's clock the film reaches `t` playing at its present pace, once a draw has started the play.
    pub fn clock_of(&self, t: f64) -> Option<Duration> {
        match self.paced {
            Some((clock, film)) => {
                Some(clock + Duration::from_secs_f64(((t - film) / self.pace()).max(0.0)))
            }
            None => self
                .started
                .map(|started| started + Duration::from_secs_f64((t - self.from).max(0.0))),
        }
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
            slowed: false,
        };
        if !self.playing {
            return now;
        }
        // A prediction can move earlier or give way to the render instant.
        // Keep elapsed time measured from started, and never charge exact
        // playing for the same interval twice when predictions recover.
        let clock = clock.max(self.target.unwrap_or(clock));
        self.target = Some(clock);
        // no frame before this one to hold to (another source came, or another view of it), where exact playing has
        // got to is where the film runs on from, not where the clock alone would have it
        if exact.is_none()
            && let Some((clock_was, film_was)) = self.paced.take()
        {
            let dt = clock.saturating_sub(clock_was).as_secs_f64();
            self.from = film_was + self.pace() * dt;
            self.started = Some(clock);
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
            // the film runs on from the last draw at its pace, which follows the pace aimed at: frames that cost more
            // than one each slow the film evenly rather than hold it a frame at a time
            let (clock_was, film_was) =
                *(self.paced).get_or_insert(self.drawn.unwrap_or((started, self.from)));
            let dt = clock.saturating_sub(clock_was).as_secs_f64();
            let aim = if self.aim > 0.0 { self.aim } else { 1.0 };
            self.pace = pace_for(self.pace(), aim, dt);
            t = film_was + self.pace * dt;
            // and never past the frame after the one drawn last: held at its start when even the pace was too fast
            let (held, lag) = self::exact(t, last, rate);
            now.behind = lag > 0.0;
            if now.behind {
                t = held;
            }
            now.slowed = self.pace < 1.0 - SLOWED;
            self.paced = Some((clock, t));
        }
        now.t = t;
        self.drawn = Some((clock, t));
        if t >= duration {
            self.playing = false;
            self.reset_clock();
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
        Some(painter.cue(t, PREROLL, until, |p, s| comp.media_frame_lay(s, &mut *p)))
    }

    /// Reads ahead the clips and pictures of the cuts the film shows in the next [`crate::media::PREROLL_STEPS`] × [`PREROLL`]
    /// seconds after `t`, so a cut waits on nothing ([`Painter::preroll_from`]). A play that stops reads nothing past
    /// the end; a looping one reads on from the start.
    ///
    /// Each time ahead is a whole frame sampled, as dear as sampling the frame drawn, so a draw samples one at most,
    /// and each only once the film has moved [`READ_EVERY`] since it was last: on a film whose frames the cache holds,
    /// sampling three frames ahead every draw cost thirty times what showing the frame did. A film without clips or
    /// pictures has nothing to read and samples nothing.
    pub fn read_ahead(&mut self, painter: &mut Painter, comp: &Comp, t: f64) {
        let pictures = painter.media.as_ref().is_some_and(|m| m.reads_pictures());
        if !comp.has_clips() && !(pictures && comp.has_pictures()) {
            return;
        }
        let anew = self.read.iter().all(Option::is_none);
        let due = self.ahead_due(t, comp.duration);
        if let Some(media) = &mut painter.media {
            media.look_ahead(due.is_some(), anew);
        }
        if let Some(at) = due {
            let soon = comp.media_frame_lay(at, &mut *painter);
            let lead = (at - t).rem_euclid(comp.duration);
            painter.preroll_from(t, at, lead, &soon, |p, s| comp.media_frame_lay(s, &mut *p));
        }
    }

    /// The time ahead of `t` to sample at this draw ([`Playback::read_ahead`]), in a film of `duration` seconds: the
    /// next in turn the film has moved [`READ_EVERY`] past since it was sampled (or gone back before), if any.
    fn ahead_due(&mut self, t: f64, duration: f64) -> Option<f64> {
        let steps = self.read.len();
        for _ in 0..steps {
            let step = self.turn;
            self.turn = (self.turn + 1) % steps;
            if self.read[step].is_some_and(|was| t >= was && t - was < READ_EVERY) {
                continue;
            }
            self.read[step] = Some(t);
            let lead = PREROLL * (step + 1) as f64;
            let at = if self.looping {
                if lead >= duration {
                    continue;
                }
                (t + lead) % duration
            } else {
                if t + lead >= duration {
                    continue;
                }
                t + lead
            };
            return Some(at);
        }
        None
    }
}

/// How far under the film's rate a pace counts as slowed ([`Now::slowed`]): a pace coming back up to the full rate
/// gets within 2 % of it in about two seconds.
const SLOWED: f64 = 0.02;

/// Exact playing's pace after `dt` seconds more, from `prev` towards `aim` (fractions of the film's rate), as
/// EffectCraft's `pace_for` smooths it: `1 − e^(−dt/τ)` of the way there, τ being [`PACE_TAU`].
pub fn pace_for(prev: f64, aim: f64, dt: f64) -> f64 {
    let k = 1.0 - (-dt.max(0.0) / PACE_TAU).exp();
    (prev + (aim - prev) * k).clamp(MIN_PACE, 1.0)
}

/// What showing a frame has cost lately, drawn and found in the frame cache, from which exact playing aims its pace
/// ([`FrameCosts::aim`]): a film that cannot draw its frames in time plays at the rate it can, evenly, rather than
/// at full rate between holds.
#[derive(Clone, Copy, Debug, Default)]
pub struct FrameCosts {
    /// seconds to draw a frame (sample, paint and draw it), once one was
    drawn: Option<f64>,
    /// seconds to show a frame the cache kept, once one was
    kept: Option<f64>,
}

/// How much of a new cost [`FrameCosts::observe`] takes in: the last four or so frames count.
const COST_WEIGHT: f64 = 0.25;

impl FrameCosts {
    /// A frame of a film at `fps` took `secs` to show, found in the frame cache (`kept`) or drawn. A cost over eight
    /// frames' time (a clip opening, a stall) counts as eight: the slowest pace ([`MIN_PACE`]) needs no more.
    pub fn observe(&mut self, kept: bool, secs: f64, fps: f64) {
        let secs = secs.clamp(0.0, 1.0 / (MIN_PACE * fps.max(1.0)));
        let cost = if kept {
            &mut self.kept
        } else {
            &mut self.drawn
        };
        *cost = Some(match *cost {
            Some(was) => was + (secs - was) * COST_WEIGHT,
            None => secs,
        });
    }

    /// The pace (a fraction of the rate `fps`, from [`MIN_PACE`] to 1) at which the frames `ahead` can each be shown
    /// in time: `ahead` says of each whether it will come from the frame cache, and leaves out one not known yet. Their
    /// costs together against the time they play in, as EffectCraft paces by the frames ready ahead; a cost not yet seen
    /// counts as nothing.
    pub fn aim(&self, ahead: impl IntoIterator<Item = bool>, fps: f64) -> f64 {
        let (mut frames, mut cost) = (0_u32, 0.0);
        for kept in ahead {
            frames += 1;
            cost += if kept { self.kept } else { self.drawn }.unwrap_or(0.0);
        }
        if cost <= 0.0 {
            return 1.0;
        }
        (frames as f64 / fps.max(1.0) / cost).clamp(MIN_PACE, 1.0)
    }
}

/// Past this share of a second's frames played slow, the second is heavy ([`Heavy`]), as the web's bake has it
/// (`runtime/engine-bake.ts`).
pub const HEAVY: f64 = 0.1;

/// How long a preview rests before it fills the frames of heavy seconds ([`Heavy::to_fill`]), as the web's bake waits.
pub const REST: f64 = 0.6;

/// The seconds of a film that played slow: frames drawn later than their time or at a slowed pace ([`Now::slowed`], exact), or
/// skipped by the clock (real time). While the preview rests, a host fills their frames into its frame cache, the second nearest the playhead
/// first, so they play at the film's rate the next time.
#[derive(Clone, Debug, Default)]
pub struct Heavy {
    /// frames played and frames played slow, by second
    seconds: std::collections::BTreeMap<i64, (u32, u32)>,
}

impl Heavy {
    /// Film frame `film` of a film at `fps` was played, `slow` or not.
    pub fn played(&mut self, film: i64, fps: f64, slow: bool) {
        let second = film.div_euclid(fps.round().max(1.0) as i64);
        let counts = self.seconds.entry(second).or_default();
        counts.0 += 1;
        counts.1 += slow as u32;
    }

    /// Forgets every second: another composition is shown.
    pub fn forget(&mut self) {
        self.seconds.clear();
    }

    /// Whether `second` played slow in more than [`HEAVY`] of its frames.
    pub fn heavy(&self, second: i64) -> bool {
        self.seconds
            .get(&second)
            .is_some_and(|&(frames, slow)| slow as f64 > HEAVY * frames as f64)
    }

    /// The next frame to fill while the preview rests at film frame `at`: the first one `held` does not answer for, in
    /// the heavy second nearest `at` (the one it is in first, then after and before it in turn), up to film frame
    /// `ends`. None once every heavy second is filled.
    pub fn to_fill(&self, at: i64, fps: f64, ends: i64, held: impl Fn(i64) -> bool) -> Option<i64> {
        let per = fps.round().max(1.0) as i64;
        let here = at.div_euclid(per);
        let mut heavy: Vec<i64> = self
            .seconds
            .keys()
            .copied()
            .filter(|&s| self.heavy(s))
            .collect();
        heavy.sort_by_key(|&s| ((s - here).abs(), s < here));
        heavy
            .into_iter()
            .flat_map(|s| (s * per).max(0)..((s + 1) * per).min(ends))
            .find(|&f| !held(f))
    }
}

/// The start of the frame that holds `t`, at `fps`. A frame's own start counts as in it, though `t * fps` comes out a
/// hair under its number (123 / 30 * 30 is 122.99999…): exact playing clamps `t` to a frame's start, and without the
/// allowance it drew the frame before again forever, as `render` takes film frames with the same allowance.
pub fn frame_start(t: f64, fps: f64) -> f64 {
    (t * fps + 1e-6).floor() / fps
}

/// The start of the film frame to show for a refresh that reaches the screen at `t` and stays for `refresh`: the one
/// that holds the middle of that time. A play starts at a refresh, so where the film's rate divides the display's, each
/// film frame starts exactly as a refresh does, and taking the frame at the refresh's own start let a prediction off
/// by a fraction of a millisecond show it a refresh early or late: one refresh for one frame, three for the next. Taken
/// at the middle, a small part of a refresh either way changes nothing. At most half a film frame on, so that where the play
/// starts, its own frame is shown first on a display slower than the film too.
pub fn frame_on(t: f64, fps: f64, refresh: std::time::Duration) -> f64 {
    frame_start(t + (refresh.as_secs_f64() / 2.0).min(0.5 / fps), fps)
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

    #[test]
    fn preroll_selects_the_draws_video_frames_through_seeks_and_cuts() {
        use crate::scene::{Frame, Item};
        let videos = |frame: Frame| {
            frame
                .items
                .into_iter()
                .filter_map(|item| match item {
                    Item::Video {
                        src,
                        id,
                        still,
                        fps,
                        ..
                    } => Some((src, id, still, fps)),
                    _ => None,
                })
                .collect::<Vec<_>>()
        };
        let mut painter = Painter::new(false);
        for extra in ["", r#"<Camera id="camera" x={320} y={180} zoom={1}/>"#] {
            let src = format!(
                r#"export default <Composition id="film" width={{640}} height={{360}} fps={{30}} duration={{8}}>
                <Repeat id="stars" count={{100}} columns={{10}} gap={{10}}><Rect id="star" w={{2}} h={{2}}/></Repeat>
                <Part id="shift" start={{1}} offset={{0.5}} speed={{2}} duration={{3}}>
                  <Video id="inside" src="one.mp4" start={{0.5}} offset={{1}} speed={{0.5}} duration={{4}}/>
                  <Video id="hidden" src="hidden.mp4" when={{0}}/>
                </Part>
                <Video id="second" src="two.mp4" start={{3}} duration={{3}}/>
                {extra}
            </Composition>;"#
            );
            let out = crate::parts::compile(&src);
            assert_eq!(out.errors(), 0, "{:?}", out.diagnostics);
            let comp = out.comp.unwrap();
            let mut seed = 2284_u32;
            let mut seen = std::collections::HashSet::new();
            for frame in [0, 29, 30, 89, 90, 91, 179, 180, 239, 0, 90, 29]
                .into_iter()
                .chain((0..256).map(|_| {
                    seed = seed.wrapping_mul(1664525).wrapping_add(1013904223);
                    seed % 240
                }))
            {
                let t = f64::from(frame) / 30.;
                let full = comp.frame_lay(t, &mut painter);
                let ahead = comp.clip_frame_lay(t, &mut painter);
                if extra.is_empty() {
                    assert!(ahead.items.len() < full.items.len());
                }
                let expected = videos(full);
                seen.extend(expected.iter().map(|v| v.0.clone()));
                assert_eq!(videos(ahead), expected, "frame {frame}");
            }
            assert_eq!(seen, ["one.mp4".to_owned(), "two.mp4".to_owned()].into());
        }
    }

    const R30: Rate = Rate { num: 30, den: 1 };

    fn secs(s: f64) -> Duration {
        Duration::from_secs_f64(s)
    }

    /// Reading ahead samples one time ahead a draw at most, each again once the film has moved [`READ_EVERY`], and
    /// all of them again at once after a seek.
    #[test]
    fn reading_ahead_samples_one_time_ahead_a_draw_at_most() {
        let mut p = Playback::new();
        p.set_playing(true);
        let mut last = [None::<f64>; crate::media::PREROLL_STEPS];
        let mut sampled = 0;
        for f in 0..300 {
            let t = f as f64 / 30.0;
            if let Some(at) = p.ahead_due(t, 60.0) {
                sampled += 1;
                let step = ((at - t) / PREROLL).round() as usize - 1;
                last[step] = Some(t);
            }
            if f < 3 {
                continue;
            }
            for (step, was) in last.iter().enumerate() {
                let was = was.unwrap_or_else(|| panic!("step {step} never read by frame {f}"));
                // each time ahead is no older than READ_EVERY and the draws it waited its turn for
                assert!(
                    t - was <= READ_EVERY + 3.0 / 30.0 + 1e-9,
                    "frame {f} step {step}"
                );
            }
        }
        assert!(sampled < 300, "{sampled} samples in 300 draws");
        assert!(sampled >= 300 / 4, "{sampled} samples in 300 draws");
        // a seek back reads every time ahead again, one a draw
        p.seek(1.0);
        let again: Vec<_> = (0..3).filter_map(|_| p.ahead_due(1.0, 60.0)).collect();
        assert_eq!(again.len(), 3);
        // past the end of a play that stops, nothing
        p.seek(59.9);
        assert!((0..3).all(|_| p.ahead_due(59.9, 60.0).is_none()));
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

    /// Real-time playing on the sound card's clock (#2227): a card that runs 0.1 % fast against the display's clock
    /// is followed, every frame drawn is the one the card is at, and the film never jumps; when the card stops
    /// telling, the display's clock runs on from where it was.
    #[test]
    fn real_time_playing_follows_the_sound_cards_clock() {
        let mut p = Playback::new();
        p.seek(2.0);
        p.set_playing(true);
        let start = secs(10.0);
        let card = |clock: f64| 2.0 + (clock - 10.0) * 1.001;
        let mut last = 2.0;
        // 5 minutes at 60 Hz
        for k in 0..60 * 300 {
            let clock = 10.0 + k as f64 / 60.0;
            if k > 0 {
                p.follow(secs(clock), card(clock));
            }
            let now = p.now(secs(clock), 1000.0, None);
            assert!(
                (now.t - card(clock)).abs() < 1e-6,
                "{k}: {} against {}",
                now.t,
                card(clock)
            );
            assert!(
                now.t >= last && now.t - last < 2.0 / 60.0,
                "{k}: jumped from {last} to {}",
                now.t
            );
            last = now.t;
        }
        assert!(
            p.started().is_some_and(|s| s < start),
            "the card ran ahead of the display"
        );
        // the card stops telling: the display's clock goes on from where the card left it
        let clock = 10.0 + 300.0;
        let at = p.now(secs(clock), 1000.0, None).t;
        let later = p.now(secs(clock + 1.0), 1000.0, None).t;
        assert!((later - at - 1.0).abs() < 1e-9);
    }

    /// The card may say a time just before the play's start (its first buffer leaves before the first frame shows):
    /// the film holds at the start until then.
    #[test]
    fn a_card_before_the_start_holds_the_film_there() {
        let mut p = Playback::new();
        p.seek(1.0);
        p.set_playing(true);
        p.now(secs(5.0), 10.0, None);
        p.follow(secs(5.01), 0.99);
        assert_eq!(p.now(secs(5.01), 10.0, None).t, 1.0);
        assert!((p.now(secs(5.03), 10.0, None).t - 1.01).abs() < 1e-9);
    }

    /// Exact playing keeps its own pace: the card's clock does not move it.
    #[test]
    fn exact_playing_does_not_follow_a_card() {
        let rate = Rate { num: 30, den: 1 };
        let mut p = Playback::new();
        p.set_playing(true);
        p.now(secs(0.0), 10.0, Some((0, rate)));
        p.now(secs(0.02), 10.0, Some((0, rate)));
        p.follow(secs(0.02), 5.0);
        assert!(p.now(secs(0.03), 10.0, Some((0, rate))).t < 0.1);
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
    fn the_pace_follows_its_aim_over_half_a_second() {
        assert_eq!(pace_for(1.0, 0.5, 0.0), 1.0);
        let half = pace_for(1.0, 0.5, PACE_TAU);
        assert!(
            (half - (1.0 - 0.5 * (1.0 - (-1.0_f64).exp()))).abs() < 1e-12,
            "{half}"
        );
        assert!((pace_for(1.0, 0.5, 10.0) - 0.5).abs() < 1e-6);
        // never below the slowest pace, never above the film's rate
        assert_eq!(pace_for(0.5, 0.0, 10.0), MIN_PACE);
        assert_eq!(pace_for(0.5, 3.0, 10.0), 1.0);
    }

    #[test]
    fn the_aim_is_the_rate_the_frames_ahead_can_be_shown_at() {
        let mut costs = FrameCosts::default();
        // nothing seen yet: the full rate
        assert_eq!(costs.aim([false; 15], 30.0), 1.0);
        costs.observe(false, 0.05, 30.0);
        costs.observe(true, 0.001, 30.0);
        // 15 frames drawn at 50 ms each play half a second in 0.75 s
        assert!((costs.aim([false; 15], 30.0) - 2.0 / 3.0).abs() < 1e-9);
        // all kept: the full rate
        assert_eq!(costs.aim([true; 15], 30.0), 1.0);
        // every other frame kept: 51 ms for each two frames, within their 67 ms
        assert_eq!(costs.aim([true, false].repeat(8), 30.0), 1.0);
        // a stall counts as eight frames' time at most
        let mut stalled = FrameCosts::default();
        stalled.observe(false, 3.0, 30.0);
        assert!((stalled.aim([false; 15], 30.0) - MIN_PACE).abs() < 1e-12);
        // and a new cost moves the old by a quarter
        costs.observe(false, 0.09, 30.0);
        assert!((costs.drawn.unwrap() - 0.06).abs() < 1e-12);
    }

    /// A host drawing a film exact at 30 fps whose frames each take `cost(film frame)` seconds, waking at the next
    /// frame's time as the stage's ticker does: the film frame each draw showed, its clock, and whether it was held.
    fn play_exact(paced: bool, cost: impl Fn(i64) -> f64) -> Vec<(i64, f64, bool)> {
        let mut p = Playback::new();
        let mut costs = FrameCosts::default();
        p.set_playing(true);
        let (mut clock, mut last, mut shown) = (0.0_f64, -1_i64, vec![]);
        while last < 299 && clock < 60.0 {
            let now = p.now(secs(clock), 10.0, Some((last, R30)));
            let film = (now.t * 30.0 + 1e-6).floor() as i64;
            if film == last {
                // nothing new: the display's next refresh, or the ticker at the next frame's time
                let next = p.clock_of((last + 1) as f64 / 30.0).unwrap().as_secs_f64();
                clock = next.max(clock + 1.0 / 240.0);
                continue;
            }
            let took = cost(film);
            costs.observe(false, took, 30.0);
            if paced {
                p.aim_pace(costs.aim([false; 15], 30.0));
            }
            shown.push((film, clock, now.behind));
            clock += took;
            last = film;
        }
        shown
    }

    /// Exact playing whose frames cost more than one each plays every frame, at the rate it can draw them, and once its
    /// pace has found that rate no longer holds frame by frame (each hold is a stop of its sound); held at full rate, it
    /// is behind at nearly every frame.
    #[test]
    fn exact_playing_slows_to_the_rate_it_can_draw() {
        // frames of 40 to 50 ms, in no order (a fixed scramble)
        let cost = |f: i64| 0.040 + ((f * 7919) % 11) as f64 * 0.001;
        // after the first two seconds: the time between frames shown, its spread, and the frames held
        let settled = |shown: &[(i64, f64, bool)]| {
            let late: Vec<_> = shown.iter().filter(|s| s.1 > 2.0).collect();
            let gaps: Vec<f64> = late.windows(2).map(|w| w[1].1 - w[0].1).collect();
            let mean = gaps.iter().sum::<f64>() / gaps.len() as f64;
            let spread =
                (gaps.iter().map(|g| (g - mean).powi(2)).sum::<f64>() / gaps.len() as f64).sqrt();
            (mean, spread, late.iter().filter(|s| s.2).count())
        };
        let paced = play_exact(true, cost);
        assert!(
            paced.windows(2).all(|w| w[1].0 == w[0].0 + 1),
            "every frame, in order"
        );
        assert_eq!(paced.last().unwrap().0, 299);
        let (mean, spread, held) = settled(&paced);
        let (unpaced_mean, unpaced_spread, unpaced_held) = settled(&play_exact(false, cost));
        // measured: 45.1 ± 3.1 ms a frame with 1 frame held paced, 45.0 ± 3.2 ms with 69 held unpaced
        assert!(
            (mean - unpaced_mean).abs() < 0.002,
            "{mean} against {unpaced_mean}"
        );
        assert!(
            spread <= unpaced_spread + 0.001,
            "{spread} against {unpaced_spread}"
        );
        assert!(
            held * 10 < unpaced_held,
            "held {held} against {unpaced_held}"
        );
    }

    #[test]
    fn a_film_that_keeps_up_plays_at_its_rate() {
        let shown = play_exact(true, |_| 0.01);
        let (start, end) = (shown[0].1, shown.last().unwrap().1);
        assert!(
            ((end - start) - 299.0 / 30.0).abs() < 0.02,
            "{}",
            end - start
        );
        assert!(shown.iter().all(|s| !s.2));
    }

    #[test]
    fn a_new_play_starts_at_the_pace_its_frames_allowed() {
        let mut p = Playback::new();
        p.aim_pace(0.5);
        p.set_playing(true);
        assert_eq!(p.pace(), 0.5);
        p.now(secs(1.0), 10.0, Some((-1, R30)));
        // 0.2 s on the clock is 0.1 s of film: frame 3, the one after the last drawn
        let now = p.now(secs(1.2), 10.0, Some((2, R30)));
        assert!(now.slowed && !now.behind);
        assert!((now.t - 0.1).abs() < 1e-9, "{}", now.t);
        assert_eq!(p.clock_of(0.2), Some(secs(1.4)));
    }

    #[test]
    fn the_heavy_seconds_nearest_the_playhead_are_filled_first() {
        let mut h = Heavy::default();
        // seconds 1 and 3 heavy (a fifth slow), 2 just past a tenth (4 of 30), 0 and 4 under it (1 of 30)
        for f in 0..150 {
            let slow = match f / 30 {
                1 | 3 => f % 5 == 0,
                2 => f == 60 || f == 61 || f == 62 || f == 63,
                _ => f % 30 == 0,
            };
            h.played(f, 30.0, slow);
        }
        assert!(!h.heavy(0) && h.heavy(1) && h.heavy(2) && h.heavy(3) && !h.heavy(4));
        // resting in second 3: its frames first, then 2 (as near as 4, which is light), then 1
        assert_eq!(h.to_fill(100, 30.0, 150, |_| false), Some(90));
        assert_eq!(h.to_fill(100, 30.0, 150, |f| f < 115), Some(115));
        assert_eq!(h.to_fill(100, 30.0, 150, |f| f >= 90), Some(60));
        assert_eq!(h.to_fill(100, 30.0, 150, |f| f >= 60), Some(30));
        assert_eq!(h.to_fill(100, 30.0, 150, |_| true), None);
        // past the end: nothing
        assert_eq!(
            h.to_fill(100, 30.0, 95, |f| (60..95).contains(&f)),
            Some(30)
        );
        h.forget();
        assert_eq!(h.to_fill(100, 30.0, 150, |_| false), None);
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

#[cfg(test)]
mod targets;
