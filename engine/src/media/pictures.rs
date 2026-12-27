//! The picture files a project's frames draw, decoded whole (a photo of 12 megapixels takes 48 MB) and kept for the
//! frames after.
//!
//! An export draws thousands of frames, and each picture in a few of them. Kept to its end and counted nowhere, 100 such
//! pictures held 4.8 GB that no other job on the computer knew of (#3026). There the ones on screen count as
//! [`Class::Now`]. The others are what a renderer keeps beside its frames, as its layers are ([`Class::Layers`]): they go,
//! the one drawn longest ago first, while more is held than [`Ledger::fills_to`], and are decoded again if drawn again.
//! Should those on screen still be too much, they let go of their pixels ([`Picture::light`]): the texture made from them
//! is what is drawn. So a frame of any number of pictures holds the pixels of one at a time.

use super::{Error, Picture};
use crate::memory::{Charge, Class, Ledger, Spare};
use std::collections::HashMap;
use std::sync::Arc;

#[derive(Default)]
pub(super) struct Pictures {
    kept: HashMap<String, Kept>,
    /// those off the screen, which a frame cache may count on
    spare: Option<Spare>,
}

struct Kept {
    picture: Result<Arc<Picture>, Error>,
    /// the frame that last drew it
    drawn: u64,
    /// its bytes in the ledger, and whether they count as on screen
    held: Option<(Charge, bool)>,
}

impl Kept {
    fn bytes(&self) -> u64 {
        (self.picture.as_ref()).map_or(0, |p| p.pixels.len() as u64)
    }

    fn count(&mut self, ledger: &Arc<Ledger>, shown: bool) {
        if self.held.as_ref().is_none_or(|(_, was)| *was != shown) && self.bytes() > 0 {
            let class = if shown { Class::Now } else { Class::Layers };
            // the old charge goes first, so that the picture never counts twice
            self.held = None;
            self.held = Some((ledger.charge(class, self.bytes()), shown));
        }
    }
}

impl Kept {
    /// Lets go of its pixels, which are read again if they are needed.
    fn lighten(&mut self) {
        if let Some(light) = self.picture.as_ref().ok().and_then(|p| p.light()) {
            self.picture = Ok(Arc::new(light));
            self.held = None;
        }
    }
}

impl Pictures {
    pub fn contains_key(&self, src: &str) -> bool {
        self.kept.contains_key(src)
    }

    pub fn insert(&mut self, src: &str, picture: Result<Arc<Picture>, Error>) {
        let kept = Kept {
            picture,
            drawn: 0,
            held: None,
        };
        self.kept.insert(src.to_owned(), kept);
    }

    /// The picture of `src`, which is kept, drawn by `frame`; counted in `ledger` when there is one.
    pub fn drawn(
        &mut self,
        src: &str,
        frame: u64,
        ledger: Option<&Arc<Ledger>>,
    ) -> Result<Arc<Picture>, Error> {
        let kept = self.kept.get_mut(src).expect("kept");
        kept.drawn = frame;
        if let Some(ledger) = ledger {
            kept.count(ledger, true);
            if ledger.used() > ledger.fills_to() {
                kept.lighten();
            }
        }
        kept.picture.clone()
    }

    /// `frame` is about to be drawn: those the frame before it did not draw make room.
    pub fn give_way(&mut self, frame: u64, ledger: &Arc<Ledger>) {
        let mut off: Vec<(u64, String)> = Vec::new();
        let mut bytes = 0;
        for (src, kept) in &mut self.kept {
            if kept.drawn + 1 < frame && kept.held.is_some() {
                kept.count(ledger, false);
                bytes += kept.bytes();
                off.push((kept.drawn, src.clone()));
            }
        }
        off.sort_unstable();
        for (_, src) in off {
            if ledger.used() <= ledger.fills_to() {
                break;
            }
            bytes -= self.kept.remove(&src).map_or(0, |k| k.bytes());
        }
        for kept in self.kept.values_mut() {
            if ledger.used() <= ledger.fills_to() {
                break;
            }
            if kept.held.as_ref().is_some_and(|(_, shown)| *shown) {
                kept.lighten();
            }
        }
        self.spare
            .get_or_insert_with(|| Spare::new(ledger.clone()))
            .set(bytes);
    }

    pub fn retain(&mut self, keep: impl Fn(&str) -> bool) {
        self.kept.retain(|src, _| keep(src));
    }

    pub fn clear(&mut self) {
        self.kept.clear();
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::media::{Backend, Decoder, Layout, Media, Pace};
    use std::path::Path;
    use std::sync::atomic::{AtomicUsize, Ordering};

    const SIDE: u32 = 32;
    const ONE: u64 = (SIDE * SIDE * 4) as u64;

    /// Pictures of one size, each of its name's length in every byte; counts how many it decodes.
    #[derive(Default)]
    struct Files(Arc<AtomicUsize>);

    impl Backend for Files {
        fn name(&self) -> &'static str {
            "files"
        }
        fn open_clip(
            &self,
            _: &Path,
            _: Option<crate::colour::Source>,
        ) -> Result<Box<dyn Decoder>, Error> {
            Err(Error("no clips".into()))
        }
        fn open_picture(&self, path: &Path) -> Result<Picture, Error> {
            self.0.fetch_add(1, Ordering::Relaxed);
            let n = value(path.file_stem().unwrap().to_str().unwrap());
            Ok(Picture::new(
                SIDE,
                SIDE,
                Layout::Rgba8,
                vec![n; ONE as usize],
                0,
            ))
        }
    }

    fn value(name: &str) -> u8 {
        name.parse().unwrap()
    }

    fn export(ledger: &Arc<Ledger>) -> (Media, Arc<AtomicUsize>) {
        let opened = Arc::new(AtomicUsize::new(0));
        let media = Media::new(Box::new(Files(opened.clone())), "/")
            .pace(Pace::Every)
            .with_ledger(ledger.clone());
        (media, opened)
    }

    /// A film of any order of pictures, some seen once and some over and over, beside others that take and give back
    /// room: every frame has its own pictures, and what is held of them, on screen or not, stays within what the caches
    /// fill the budget to. One that let go of its pixels reads the same ones again.
    #[test]
    fn a_monkey_exporting_pictures_stays_within_the_ledger() {
        for seed in 1..=40u64 {
            let mut x = seed.wrapping_mul(0x9e37_79b9_7f4a_7c15);
            let mut random = move |n: u64| {
                x ^= x << 13;
                x ^= x >> 7;
                x ^= x << 17;
                (x >> 20) % n
            };
            let ledger = Arc::new(Ledger::new(10 * ONE));
            let (mut m, opened) = export(&ledger);
            let mut others = None;
            let mut light = 0;
            for frame in 0..300 {
                if random(10) == 0 {
                    others = Some(ledger.charge(Class::Ahead, random(9) * ONE));
                }
                m.next_frame();
                let kept = ledger.held(Class::Layers);
                assert!(
                    kept == 0 || ledger.used() <= ledger.fills_to(),
                    "seed {seed}, frame {frame}: {kept} kept past the budget"
                );
                // mostly the ones near the frame, now and then any
                let shown: Vec<u64> = (0..random(4))
                    .map(|i| match random(8) {
                        0 => random(60),
                        _ => (frame / 10 + i) % 60,
                    })
                    .collect();
                for n in &shown {
                    let p = m.picture(&format!("{n}.png")).unwrap();
                    light += usize::from(p.pixels.is_empty());
                    let again = p.whole().unwrap();
                    let pixels = &again.as_ref().unwrap_or(&p).pixels;
                    assert_eq!(*pixels, vec![value(&n.to_string()); ONE as usize]);
                    let used = ledger.used();
                    let beside = used - ledger.held(Class::Now) - ledger.held(Class::Layers);
                    assert!(
                        used <= ledger.fills_to().max(beside),
                        "seed {seed}, {frame}"
                    );
                }
                let mut each = shown.clone();
                each.sort_unstable();
                each.dedup();
                // counted once however often the frame draws it, and still there for a second draw
                let before = opened.load(Ordering::Relaxed);
                each.iter()
                    .for_each(|n| drop(m.picture(&format!("{n}.png"))));
                assert_eq!(opened.load(Ordering::Relaxed), before);
            }
            assert!(light > 0, "seed {seed}: the budget was never short");
            drop((m, others));
            assert_eq!(ledger.used(), 0, "seed {seed}");
        }
    }

    /// With room for it, a picture that comes back is not decoded again.
    #[test]
    fn a_picture_that_fits_is_decoded_once() {
        let ledger = Arc::new(Ledger::new(100 * ONE));
        let (mut m, opened) = export(&ledger);
        for frame in 0..60 {
            m.next_frame();
            m.picture(&format!("{}.png", frame % 20)).unwrap();
        }
        assert_eq!(opened.load(Ordering::Relaxed), 20);
        assert_eq!(ledger.used(), 20 * ONE);
    }
}
