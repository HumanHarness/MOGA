//! Decoded frames' buffers on the GPU, made once and used again by whichever clip next needs one of their size.
//!
//! Each clip had its own, made as it opened and let go as it closed. Video memory did not come back on Windows once a
//! Direct3D 11 texture had also been opened by the renderer's device, though both had let go of it: every time 4K clips
//! came back into an export it held 1.5 to 2.4 GB more, 16.6 GB after five minutes of film (BEAR-PC, #3026). Kept here,
//! as many are made as were ever drawn or read ahead at one time, however many clips open and however long the film.

use std::sync::{Arc, Mutex};

pub(crate) struct Reuse<T> {
    kept: Mutex<Kept<T>>,
}

struct Kept<T> {
    /// oldest use first
    buffers: Vec<Buffer<T>>,
    /// the most bytes in use at one time
    most: u64,
}

struct Buffer<T> {
    size: (u32, u32),
    bytes: u64,
    held: Arc<T>,
}

impl<T> Buffer<T> {
    /// No picture holds it. Only [`Reuse::take`], which holds the lock, hands it out again.
    fn idle(&self) -> bool {
        Arc::strong_count(&self.held) == 1
    }
}

impl<T> Kept<T> {
    fn bytes(&self, which: impl Fn(&Buffer<T>) -> bool) -> u64 {
        self.buffers
            .iter()
            .filter(|b| which(b))
            .map(|b| b.bytes)
            .sum()
    }

    /// Hands out the last, counted as used now.
    fn used(&mut self) -> Arc<T> {
        let held = self.buffers.last().expect("one was added").held.clone();
        self.most = self.most.max(self.bytes(|b| !b.idle()));
        held
    }
}

impl<T> Reuse<T> {
    pub const fn new() -> Self {
        Self {
            kept: Mutex::new(Kept {
                buffers: Vec::new(),
                most: 0,
            }),
        }
    }

    /// A buffer of `size` that no picture holds, its last frame still in it; one `make` makes, of `bytes`, when there is
    /// none. It is the caller's until the last clone of it is dropped.
    ///
    /// Those of other sizes stay for the clips that come back, up to as much again as was ever in use at one time: a film
    /// that goes back and forth between two sizes makes the buffers of each once.
    pub fn take<E>(
        &self,
        size: (u32, u32),
        bytes: u64,
        make: impl FnOnce() -> Result<T, E>,
    ) -> Result<Arc<T>, E> {
        {
            let mut kept = self.kept.lock().unwrap_or_else(|e| e.into_inner());
            if let Some(i) = kept.buffers.iter().position(|b| b.size == size && b.idle()) {
                let buffer = kept.buffers.remove(i);
                kept.buffers.push(buffer);
                return Ok(kept.used());
            }
        }
        // made with no lock held: other clips' threads take theirs meanwhile
        let held = Arc::new(make()?);
        let mut kept = self.kept.lock().unwrap_or_else(|e| e.into_inner());
        kept.buffers.push(Buffer { size, bytes, held });
        let held = kept.used();
        while kept.bytes(|_| true) > 2 * kept.most {
            let Some(oldest) = kept.buffers.iter().position(Buffer::idle) else {
                break;
            };
            kept.buffers.remove(oldest);
        }
        Ok(held)
    }

    /// Lets go of those no picture holds: a preview at rest needs none.
    pub fn free(&self) {
        let mut kept = self.kept.lock().unwrap_or_else(|e| e.into_inner());
        kept.buffers.retain(|b| !b.idle());
        kept.most = kept.bytes(|_| true);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::convert::Infallible;
    use std::sync::atomic::{AtomicU64, AtomicUsize, Ordering};

    struct Texture(AtomicU64);

    fn take(pool: &Reuse<Texture>, side: u32, made: &AtomicUsize) -> Arc<Texture> {
        let made = || {
            made.fetch_add(1, Ordering::Relaxed);
            Ok::<_, Infallible>(Texture(AtomicU64::new(0)))
        };
        pool.take((side, side), u64::from(side), made).unwrap()
    }

    /// Clips of two sizes open, hold up to six frames each and close, over and over: no more buffers are made in a long
    /// film than in its first rounds.
    #[test]
    fn a_longer_film_makes_no_more_buffers() {
        let pool = Reuse::new();
        let made = AtomicUsize::new(0);
        let mut rounds = Vec::new();
        for round in 0..100 {
            let side = [38, 19][round % 2];
            let mut clips: Vec<Vec<_>> = vec![vec![]; 4];
            for frame in 0..200 {
                let clip = &mut clips[frame % 4];
                if clip.len() == 6 {
                    clip.remove(0);
                }
                clip.push(take(&pool, side, &made));
            }
            rounds.push(made.load(Ordering::Relaxed));
        }
        assert_eq!(rounds[1], rounds[99], "{rounds:?}");
        assert_eq!(rounds[1], 48);
    }

    /// Clips' threads take and drop buffers of three sizes in any order, as a preview rests now and then: none is ever in
    /// two hands, and what is kept stays within twice what was in use at one time.
    #[test]
    fn a_monkey_never_gets_a_buffer_in_use() {
        let pool = Reuse::new();
        let made = AtomicUsize::new(0);
        std::thread::scope(|scope| {
            for thread in 1..=4u64 {
                let (pool, made) = (&pool, &made);
                scope.spawn(move || {
                    let mut x = thread.wrapping_mul(0x9e37_79b9_7f4a_7c15);
                    let mut random = move |n: u64| {
                        x ^= x << 13;
                        x ^= x >> 7;
                        x ^= x << 17;
                        (x >> 20) % n
                    };
                    let mut held: Vec<(u64, Arc<Texture>)> = Vec::new();
                    for step in 0..5_000 {
                        match random(20) {
                            0 => pool.free(),
                            1..=9 if !held.is_empty() => {
                                let (mark, t) =
                                    held.swap_remove(random(held.len() as u64) as usize);
                                assert_eq!(t.0.load(Ordering::Relaxed), mark, "written by another");
                            }
                            _ if held.len() < 8 => {
                                let t = take(pool, 1 << random(3), made);
                                let mark = thread << 32 | step;
                                t.0.store(mark, Ordering::Relaxed);
                                held.push((mark, t));
                            }
                            _ => {}
                        }
                        let kept = pool.kept.lock().unwrap();
                        assert!(kept.buffers.len() <= 256, "{}", kept.buffers.len());
                    }
                });
            }
        });
        let kept = pool.kept.lock().unwrap();
        assert!(kept.bytes(|_| true) <= 2 * kept.most);
        drop(kept);
        pool.free();
        assert!(pool.kept.lock().unwrap().buffers.is_empty());
    }
}
