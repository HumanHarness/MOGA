//! Where a film's sound is cut against its frames: the rule a backend that writes the sound itself follows
//! (`windows::Sound::write`). The sound comes in samples of any length (a resampled wav's are long, an m4a's short);
//! after each frame it is written up to that frame's end, and at the film's end it is cut there. Model-checked by
//! formal/export (`Export.tla`, whose negative controls are the two ways it went wrong on BEAR-PC).

/// What to do with the sample starting at `at` (ticks), `len` long, when the sound is being written up to `until` of a
/// film that ends at `end` (`until == end` once the last frame is written; before, `end` is unknown: `i64::MAX`).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Step {
    /// write it whole
    Write,
    /// keep it for a later frame: it runs past the frame written
    Hold,
    /// write its first `keep` ticks, and end the sound: the film ends inside it
    Cut { keep: i64 },
    /// it starts at or after the film's end: the sound is over
    End,
}

pub fn step(at: i64, len: i64, until: i64, end: i64) -> Step {
    if at >= end {
        Step::End
    } else if at + len > until && until < end {
        Step::Hold
    } else if at + len > end {
        Step::Cut { keep: end - at }
    } else {
        Step::Write
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A small deterministic generator (xorshift), so a failure names its seed.
    struct Rng(u64);
    impl Rng {
        fn below(&mut self, n: u64) -> u64 {
            self.0 ^= self.0 << 13;
            self.0 ^= self.0 >> 7;
            self.0 ^= self.0 << 17;
            self.0 % n
        }
    }

    /// Writes `samples` (lengths) against `frames` frames of `tick` as a backend does: up to each frame's end, then cut
    /// at the film's; what was written, as (start, length).
    fn export(samples: &[i64], frames: i64, tick: i64) -> Vec<(i64, i64)> {
        let mut written = Vec::new();
        let (mut next, mut held, mut done) = (0usize, None::<usize>, false);
        let starts: Vec<i64> = samples
            .iter()
            .scan(0, |a, l| {
                let s = *a;
                *a += l;
                Some(s)
            })
            .collect();
        let end = frames * tick;
        let mut write = |until: i64, end: i64, written: &mut Vec<(i64, i64)>| {
            while !done {
                let i = match held.take() {
                    Some(i) => i,
                    None if next < samples.len() => {
                        next += 1;
                        next - 1
                    }
                    None => {
                        done = true;
                        break;
                    }
                };
                match step(starts[i], samples[i], until, end) {
                    Step::End => done = true,
                    Step::Hold => {
                        held = Some(i);
                        break;
                    }
                    Step::Cut { keep } => {
                        written.push((starts[i], keep));
                        done = true;
                    }
                    Step::Write => written.push((starts[i], samples[i])),
                }
            }
        };
        for n in 0..frames {
            write((n + 1) * tick, i64::MAX, &mut written);
        }
        write(end, end, &mut written);
        written
    }

    #[test]
    fn a_monkey_never_finds_sound_past_the_film_or_missing() {
        for seed in 1..=2000u64 {
            let mut r = Rng(seed * 0x9e37_79b9);
            let tick = 1 + r.below(400) as i64;
            let frames = r.below(40) as i64;
            let samples: Vec<i64> = (0..r.below(60))
                .map(|_| 1 + r.below(3 * tick as u64 + 50) as i64)
                .collect();
            let written = export(&samples, frames, tick);
            let total: i64 = samples.iter().sum();
            let want = total.min(frames * tick);
            let mut at = 0;
            for &(s, l) in &written {
                assert_eq!(s, at, "seed {seed}: a gap or overlap at {at}");
                assert!(
                    l > 0 && s + l <= frames * tick,
                    "seed {seed}: past the film's end"
                );
                at = s + l;
            }
            assert_eq!(at, want, "seed {seed}: the sound ends at {at}, not {want}");
        }
    }

    #[test]
    fn a_long_sample_waits_for_the_frame_it_ends_in() {
        // frames of 3; one sample of 10 over a film of 9: held twice, cut at the end
        assert_eq!(step(0, 10, 3, i64::MAX), Step::Hold);
        assert_eq!(step(0, 10, 9, 9), Step::Cut { keep: 9 });
        assert_eq!(export(&[10], 3, 3), [(0, 9)]);
        assert_eq!(export(&[4, 3], 3, 3), [(0, 4), (4, 3)]);
    }
}
