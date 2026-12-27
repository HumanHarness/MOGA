//! The picture files a project's frames draw, decoded whole (a photo of 12 megapixels takes 48 MB) and kept for the
//! frames after.
//!
//! An export draws thousands of frames, and each picture in a few of them. Kept to its end and counted nowhere, 100 such
//! pictures held 4.8 GB that no other job on the computer knew of (#3026). There the ones on screen count as
//! [`Class::Now`]. The others are what a renderer keeps beside its frames, as its layers are ([`Class::Layers`]): they go,
//! the one drawn longest ago first, while more is held than [`Ledger::fills_to`], and are decoded again if drawn again.
//! Should those on screen still be too much, they let go of their pixels ([`Picture::light`]): the texture made from them
//! is what is drawn. So a frame of any number of pictures holds the pixels of one at a time.
//!
//! Those seen coming ([`Pictures::read`]) are decoded on threads, a few at once, and stay until their cut.
//!
//! A preview counts and lets go of them alike, but its drawing thread is not to wait on a decode: it lets go of the
//! pixels of one on screen only once the next frame is drawn, not as it is handed over.
//! And the frame cache makes room before they do: a photo decoded again holds up a draw for 100 ms, a frame drawn again
//! costs a few.

use super::{Error, Picture};
use crate::memory::{Charge, Class, Ledger, Spare};
use std::collections::HashMap;
use std::sync::Arc;
use std::sync::mpsc::{Receiver, TryRecvError};
use std::thread::JoinHandle;

/// Pictures decoded ahead at once: each takes a core, and its pixels are not counted until it has come.
fn reads() -> usize {
    (crate::parallel::available() / 4).clamp(2, 4)
}

type Got = Result<Picture, Error>;

#[derive(Default)]
pub(super) struct Pictures {
    kept: HashMap<String, Kept>,
    /// those off the screen, which a frame cache may count on
    spare: Option<Spare>,
    /// those being read ahead
    coming: HashMap<String, Coming>,
    /// the threads that read them, also those of pictures no longer wanted
    threads: Vec<JoinHandle<()>>,
}

/// As a clip's opening thread is: no decode runs on while the process takes down what it uses.
impl Drop for Pictures {
    fn drop(&mut self) {
        for thread in self.threads.drain(..) {
            let _ = thread.join();
        }
    }
}

struct Coming {
    got: Receiver<Got>,
    until: u64,
}

struct Kept {
    picture: Result<Arc<Picture>, Error>,
    /// the frame that last drew it
    drawn: u64,
    /// seen coming, and not drawn since: until where in the film it stays for its cut ([`super::Media::coming`])
    until: Option<u64>,
    /// its bytes in the ledger, and the class they count in
    held: Option<(Charge, Class)>,
}

impl Kept {
    fn bytes(&self) -> u64 {
        (self.picture.as_ref()).map_or(0, |p| p.pixels.len() as u64)
    }

    fn count(&mut self, ledger: &Arc<Ledger>, class: Class) {
        if self.held.as_ref().is_none_or(|(_, was)| *was != class) && self.bytes() > 0 {
            // the old charge goes first, so that the picture never counts twice
            self.held = None;
            self.held = Some((ledger.charge(class, self.bytes()), class));
        }
    }
}

/// Whether the pictures are to make room. In a preview the frame cache is, before them.
fn short(ledger: &Ledger, live: bool) -> bool {
    let first = if live { ledger.held(Class::Later) } else { 0 };
    ledger.used().saturating_sub(first) > ledger.fills_to()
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
            until: None,
            held: None,
        };
        self.kept.insert(src.to_owned(), kept);
    }

    /// Reads `src` ahead with `open`, to stay `until` then, unless it is here already. One there is no room or no thread
    /// for now is asked for again as it is seen again, and read by the draw that shows it if it is not.
    pub fn read(
        &mut self,
        src: &str,
        frame: u64,
        until: u64,
        ledger: &Arc<Ledger>,
        open: impl FnOnce() -> Got + Send + 'static,
    ) {
        if let Some(kept) = self.kept.get(src) {
            let shown = kept.drawn + 1 >= frame && kept.drawn > 0;
            if shown || kept.picture.is_err() || kept.bytes() > 0 {
                return self.await_cut(src, until, ledger);
            }
        }
        // what is kept for no draw in sight gives way to it
        let held = ledger.used().saturating_sub(ledger.below(Class::Asked));
        if let Some(coming) = self.coming.get_mut(src) {
            coming.until = coming.until.max(until);
            return;
        }
        if self.threads.len() >= reads() || held >= ledger.fills_to() {
            return;
        }
        let (tx, rx) = std::sync::mpsc::channel();
        let read = move || drop(tx.send(open()));
        if let Ok(thread) = crate::parallel::spawn("moga-picture".into(), read) {
            self.threads.push(thread);
            self.coming
                .insert(src.to_owned(), Coming { got: rx, until });
        }
    }

    /// Those read ahead that have come since the last call, and until when each stays.
    pub fn come(&mut self) -> Vec<(String, u64, Got)> {
        self.threads.retain(|t| !t.is_finished());
        let mut got = Vec::new();
        self.coming.retain(|src, c| match c.got.try_recv() {
            Err(TryRecvError::Empty) => true,
            Ok(picture) => {
                got.push((src.clone(), c.until, picture));
                false
            }
            // its thread panicked: the draw that shows it reads it
            Err(TryRecvError::Disconnected) => false,
        });
        got
    }

    /// `src` as it is being read ahead, waited for: it comes sooner than read again.
    pub fn arrived(&mut self, src: &str) -> Option<Got> {
        self.coming.remove(src)?.got.recv().ok()
    }

    /// The picture of `src`, which is kept, is to stay for its cut `until` then.
    pub fn await_cut(&mut self, src: &str, until: u64, ledger: &Arc<Ledger>) {
        if let Some(kept) = self.kept.get_mut(src) {
            kept.until = Some(until);
            if kept.held.as_ref().is_none_or(|(_, c)| *c != Class::Now) {
                kept.count(ledger, Class::Ahead);
            }
        }
    }

    /// The picture of `src`, which is kept, drawn by `frame`.
    pub fn drawn(
        &mut self,
        src: &str,
        frame: u64,
        ledger: &Arc<Ledger>,
        live: bool,
    ) -> Result<Arc<Picture>, Error> {
        let kept = self.kept.get_mut(src).expect("kept");
        kept.drawn = frame;
        kept.until = None;
        kept.count(ledger, Class::Now);
        // with its pixels if they are here: its texture is made from them now
        let picture = kept.picture.clone();
        if !live && short(ledger, live) {
            kept.lighten();
        }
        picture
    }

    /// `frame` is about to be drawn: those the frame before it did not draw make room. `now`: where the
    /// film is, as those read ahead wait for their cut. `live`: in a preview.
    pub fn give_way(&mut self, frame: u64, ledger: &Arc<Ledger>, live: bool, now: u64) {
        let mut off: Vec<(u64, String)> = Vec::new();
        let mut bytes = 0;
        for (src, kept) in &mut self.kept {
            if kept.drawn + 1 < frame && kept.held.is_some() {
                if kept.until.is_some_and(|until| now <= until) {
                    kept.count(ledger, Class::Ahead);
                    continue;
                }
                kept.count(ledger, Class::Layers);
                bytes += kept.bytes();
                off.push((kept.drawn, src.clone()));
            }
        }
        off.sort_unstable();
        for (_, src) in off {
            if !short(ledger, live) {
                break;
            }
            bytes -= self.kept.remove(&src).map_or(0, |k| k.bytes());
        }
        for kept in self.kept.values_mut() {
            if !short(ledger, live) {
                break;
            }
            if matches!(kept.held, Some((_, Class::Now))) {
                kept.lighten();
            }
        }
        // a preview's frame cache is not to count on them
        if !live {
            self.spare
                .get_or_insert_with(|| Spare::new(ledger.clone()))
                .set(bytes);
        }
    }

    pub fn retain(&mut self, keep: impl Fn(&str) -> bool) {
        self.kept.retain(|src, _| keep(src));
        self.coming.retain(|src, _| keep(src));
    }

    pub fn clear(&mut self) {
        self.kept.clear();
        self.coming.clear();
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
        fn open_picture(&self, path: &Path, _: u64) -> Result<Picture, Error> {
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
                // and one of the frames to come is read ahead, though not always drawn
                if random(2) == 0 {
                    let draws = 1 + random(15);
                    let n = ((frame + draws) / 10 + random(4)) % 60;
                    m.read_picture(&format!("{n}.png"), draws);
                    while m.pictures.threads.iter().any(|t| !t.is_finished()) {
                        std::thread::yield_now();
                    }
                }
            }
            assert!(light > 0, "seed {seed}: the budget was never short");
            drop((m, others));
            assert_eq!(ledger.used(), 0, "seed {seed}");
        }
    }

    /// A preview that plays, stops and jumps about, with looks ahead that come true or do not, a file replaced now and
    /// then, beside others that take and give back room: every draw has its own pixels, what is kept for no draw in
    /// sight never holds more than the budget leaves, and nothing stays counted.
    #[test]
    fn a_monkey_previewing_pictures_stays_within_the_ledger() {
        let mut ahead = 0;
        for seed in 1..=40u64 {
            let mut x = seed.wrapping_mul(0x9e37_79b9_7f4a_7c15);
            let mut random = move |n: u64| {
                x ^= x << 13;
                x ^= x >> 7;
                x ^= x << 17;
                (x >> 20) % n
            };
            let ledger = Arc::new(Ledger::new(10 * ONE));
            let mut m = Media::new(Box::new(Files::default()), "/")
                .pace(Pace::Live)
                .with_ledger(ledger.clone());
            let (mut others, mut cache) = (None, None);
            let (mut at, mut playing) = (0, false);
            for frame in 0..300 {
                match random(40) {
                    0 => at = random(60),
                    1 => playing = !playing,
                    2 => m.interpret(&format!("{}.png", random(60)), None),
                    3 => others = Some(ledger.charge(Class::Ahead, random(9) * ONE)),
                    4 => cache = Some(ledger.charge(Class::Later, random(9) * ONE)),
                    _ => at += u64::from(playing && frame % 5 == 0),
                }
                m.next_frame();
                assert!(
                    ledger.held(Class::Layers) == 0 || !short(&ledger, true),
                    "seed {seed}, frame {frame}"
                );
                let mut shown = 0;
                for n in (at..at + random(4)).map(|n| n % 60) {
                    let p = m.picture(&format!("{n}.png")).unwrap();
                    let again = p.whole().unwrap();
                    let pixels = &again.as_ref().unwrap_or(&p).pixels;
                    assert_eq!(*pixels, vec![value(&n.to_string()); ONE as usize]);
                    shown += ONE;
                }
                assert!(ledger.held(Class::Now) <= shown + 3 * ONE);
                if playing {
                    m.look_ahead(true, false);
                    // of the pictures coming, now and then one that will not be shown
                    let n = [at + 1 + random(4), random(60)][usize::from(random(8) == 0)];
                    m.read_picture(&format!("{}.png", n % 60), 0);
                    ahead += u64::from(!m.pictures.coming.is_empty());
                    assert!(m.pictures.threads.len() <= reads());
                }
            }
            drop((m, others, cache));
            assert_eq!(ledger.used(), 0, "seed {seed}");
        }
        assert!(ahead > 0);
    }

    /// Photos that take longer to decode than a frame lasts, one after another: only the first, which nothing came
    /// before, is decoded by the draw that shows it.
    #[test]
    fn a_preview_reads_a_photo_before_its_cut() {
        struct Slow(Arc<std::sync::Mutex<Vec<bool>>>, std::thread::ThreadId);
        impl Backend for Slow {
            fn name(&self) -> &'static str {
                "slow"
            }
            fn open_clip(
                &self,
                _: &Path,
                _: Option<crate::colour::Source>,
            ) -> Result<Box<dyn Decoder>, Error> {
                Err(Error("no clips".into()))
            }
            fn open_picture(&self, _: &Path, _: u64) -> Result<Picture, Error> {
                std::thread::sleep(std::time::Duration::from_millis(20));
                let drawing = std::thread::current().id() == self.1;
                self.0.lock().unwrap().push(drawing);
                Ok(Picture::new(1, 1, Layout::Rgba8, vec![255; 4], 0))
            }
        }
        let photos: String = (0..5)
            .map(|n| {
                format!(r#"<Image id="p{n}" src="{n}.png" w={{16}} h={{10}} start={{{n}}} duration={{1}} />"#)
            })
            .collect();
        let out = crate::parts::compile(&format!(
            "export default (<Composition id=\"film\" width={{16}} height={{10}} fps={{30}} duration={{5}}>{photos}</Composition>);"
        ));
        assert_eq!(out.errors(), 0, "{:?}", out.diagnostics);
        let comp = out.comp.unwrap();
        let opened = Arc::default();
        let backend = Slow(Arc::clone(&opened), std::thread::current().id());
        let mut painter = crate::Painter::new(false);
        painter.media = Some(Media::new(Box::new(backend), "/").pace(Pace::Live));
        let mut playback = crate::playback::Playback::default();
        for frame in 0..150 {
            let t = f64::from(frame) / 30.0;
            let sampled = comp.frame_lay(t, &mut painter);
            painter.paint(&sampled);
            playback.read_ahead(&mut painter, &comp, t);
            std::thread::sleep(std::time::Duration::from_millis(5));
        }
        assert_eq!(*opened.lock().unwrap(), [true, false, false, false, false]);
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
