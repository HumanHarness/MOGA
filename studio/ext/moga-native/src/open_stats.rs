//! What the first picture of an opened preview waited for (#3077), logged once it is on its way to the screen: a
//! preview that stays empty for seconds now and then says which step took them. Logged at info under `moga_native`, as
//! play_stats.rs is.
//!
//! `stage open: whole picture after 712 ms: loader asked 38, source read 171, compiled 246, files told 262, device 301,
//! source opened 340, renderer 655, first drawn 668, 2 draws`
//!
//! Each number is the milliseconds since the view was made when that step was done. The steps run beside each other
//! (the loader has a thread of its own, the renderer's shaders another), so what the picture waited for is what ends
//! last before `first drawn`. A picture drawn first without a clip or page still to come is drawn again: the time from
//! `first drawn` to the whole one is theirs.

use std::time::Instant;

/// When the loader's steps of one load were done, on its own thread.
#[derive(Clone, Copy)]
pub struct Loaded {
    pub asked: Instant,
    pub read: Instant,
    pub compiled: Instant,
    pub told: Instant,
}

/// The steps up to the first whole picture of one view.
pub struct OpenStats {
    made: Instant,
    pub device: Option<Instant>,
    pub loaded: Option<Loaded>,
    pub opened: Option<Instant>,
    pub renderer: Option<Instant>,
    drawn: Option<Instant>,
    draws: u32,
}

impl OpenStats {
    /// For a view made at `made`.
    pub fn new(made: Instant) -> Self {
        Self {
            made,
            device: None,
            loaded: None,
            opened: None,
            renderer: None,
            drawn: None,
            draws: 0,
        }
    }

    /// A picture drawn at `at`.
    pub fn drew(&mut self, at: Instant) {
        self.drawn.get_or_insert(at);
        self.draws += 1;
    }

    /// The line, for a picture whole at `whole`.
    pub fn line(&self, whole: Instant) -> String {
        let since = |at: Instant| at.saturating_duration_since(self.made).as_millis();
        let steps = [
            ("loader asked", self.loaded.map(|l| l.asked)),
            ("source read", self.loaded.map(|l| l.read)),
            ("compiled", self.loaded.map(|l| l.compiled)),
            ("files told", self.loaded.map(|l| l.told)),
            ("device", self.device),
            ("source opened", self.opened),
            ("renderer", self.renderer),
            ("first drawn", self.drawn),
        ];
        let steps: String = steps
            .into_iter()
            .filter_map(|(name, at)| at.map(|at| format!("{name} {}, ", since(at))))
            .collect();
        format!(
            "stage open: whole picture after {} ms: {steps}{} draws",
            since(whole),
            self.draws
        )
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::Duration;

    #[test]
    fn each_step_is_told_from_when_the_view_was_made_and_one_not_taken_is_left_out() {
        let made = Instant::now();
        let at = |ms: u64| made + Duration::from_millis(ms);
        let mut stats = OpenStats::new(made);
        stats.device = Some(at(30));
        stats.drew(at(60));
        stats.drew(at(900));
        assert_eq!(
            stats.line(at(905)),
            "stage open: whole picture after 905 ms: device 30, first drawn 60, 2 draws"
        );
    }
}
