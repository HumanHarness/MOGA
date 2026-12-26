// A clip read from its original at first and from a proxy later (#2898): the two are different pictures, and a kept frame
// is found again only while the clip is read from the file it was drawn from.
use super::give_back::{Rig, account};
use super::*;
use moga_gpu::media::{Backend, Decoder, Error, Layout, Media, Pace, Picture, Timing};
use sha2::{Digest, Sha256};
use std::os::unix::fs::MetadataExt;
use std::path::{Path, PathBuf};

const CLIP: &str = "media/a.mp4";

/// A file of one byte: a second of frames of that grey.
struct Grey(u8, Timing);

impl Decoder for Grey {
    fn timing(&self) -> &Timing {
        &self.1
    }
    fn frame(&mut self, _: usize) -> Result<Picture, Error> {
        let pixels = [[self.0; 3].as_slice(), &[255]].concat();
        Ok(Picture::new(1, 1, Layout::Rgba8, pixels, 0))
    }
}

struct Greys;

impl Backend for Greys {
    fn name(&self) -> &'static str {
        "greys"
    }
    fn open_clip(
        &self,
        path: &Path,
        _: Option<moga_gpu::colour::Source>,
    ) -> Result<Box<dyn Decoder>, Error> {
        let times = (0..30).map(|i| f64::from(i) / 30.).collect();
        Ok(Box::new(Grey(
            std::fs::read(path).unwrap()[0],
            Timing { times, end: 1. },
        )))
    }
}

/// A film of a second that shows one clip all through.
struct Film {
    rig: Rig,
    dir: PathBuf,
}

impl Film {
    /// The clip's own grey is 0, its 720p proxy's 100 and its 540p proxy's 200.
    fn new(name: &str) -> Self {
        Self::with(name, "")
    }

    /// The film with `other` layers on top.
    fn with(name: &str, other: &str) -> Self {
        let dir = std::env::temp_dir().join(format!("moga-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(dir.join("media")).unwrap();
        std::fs::create_dir_all(dir.join("out/footage")).unwrap();
        std::fs::write(dir.join(CLIP), [0]).unwrap();
        let clip = format!(
            r#"<Video id="v" src="{CLIP}" fit="fill" x={{32}} y={{32}} w={{64}} h={{64}}/>{other}"#
        );
        let mut rig = Rig::showing(64, 1, &clip);
        // nothing filled: only the frames asked for are drawn
        rig.stage.heavy = Default::default();
        rig.stage.media = [(CLIP.to_owned(), "1".to_owned())].into();
        let mut film = Self { rig, dir };
        film.open();
        film
    }

    /// The film opened anew, as a load does: what is kept stays.
    fn open(&mut self) {
        let media = Media::new(Box::new(Greys), &self.dir)
            .pace(Pace::Live)
            .told(files_read(&self.dir, [CLIP]));
        self.rig.stage.shown.as_mut().unwrap().session.painter.media = Some(media);
        self.rig.stage.restamp();
        self.rig.stage.edited();
        self.rig.stage.last = None;
    }

    /// A finished proxy, as ops/proxy-variants.ts leaves one.
    fn publish(&mut self, size: u32, grey: u8) {
        let file = std::fs::canonicalize(self.dir.join(CLIP)).unwrap();
        let stat = file.metadata().unwrap();
        let nanos = |s: i64, n: i64| i128::from(s) * 1_000_000_000 + i128::from(n);
        let key = Sha256::digest(format!(
            "{}\0{}\0{}\0{}",
            file.to_str().unwrap(),
            stat.len(),
            nanos(stat.mtime(), stat.mtime_nsec()),
            nanos(stat.ctime(), stat.ctime_nsec()),
        ));
        let id = format!("v2-{key:x}-{size}-h264");
        let folder = self.dir.join(format!("out/footage/{id}.proxy"));
        std::fs::create_dir_all(&folder).unwrap();
        let proxy = folder.join("proxy.mp4");
        std::fs::write(&proxy, [grey]).unwrap();
        let stat = proxy.metadata().unwrap();
        let times: Vec<f64> = (0..30).map(|i| f64::from(i) / 30.).collect();
        let done = json!({
            "id": id, "size": size, "format": "h264", "encoder": "libx264", "bytes": 1,
            "modified": nanos(stat.mtime(), stat.mtime_nsec()).to_string(),
            "width": 320, "height": 180, "frames": 30, "times": times, "end": 1, "auto": true,
        });
        std::fs::write(folder.join("done"), done.to_string()).unwrap();
        self.changed();
    }

    fn choose(&mut self, mode: &str, size: u32) {
        let chosen = json!({ "mode": mode, "size": size, "format": "h264" });
        let file = self.dir.join("out/footage/preview.json");
        std::fs::write(file, chosen.to_string()).unwrap();
        self.changed();
    }

    /// The studio says so once a proxy is made or another is chosen.
    fn changed(&mut self) {
        let ask = serde_json::from_value(json!({ "op": "proxies" })).unwrap();
        let shown = self.rig.stage.shown.as_mut().unwrap();
        shown.session.answer(ask, None).unwrap();
    }

    fn media(&self) -> &Media {
        let shown = self.rig.stage.shown.as_ref().unwrap();
        shown.session.painter.media.as_ref().unwrap()
    }

    /// The grey of the file the clip is read from.
    fn read(&self) -> u8 {
        match self.media().file_read(CLIP) {
            None => 0,
            Some(proxy) if proxy.ends_with("-720-h264.proxy") => 100,
            Some(_) => 200,
        }
    }

    /// Lets the host draw `frame` until nothing is on its way, and answers the grey shown.
    fn frame(&mut self, frame: usize) -> u8 {
        let t = (frame as f64 + 0.5) / 30.;
        self.rig.stage.set_prop("t", Some(&json!(t)));
        let deadline = Instant::now() + Duration::from_secs(15);
        loop {
            let before = self.rig.misses();
            let drawn = self.rig.drawn();
            // a frame found kept says nothing of the clip
            let late = self.rig.misses() > before && {
                let clips = self.media().timeliness();
                clips.behind + clips.waiting > 0
            };
            if !late && !self.media().moving() && !self.rig.stage.read_anew {
                let [grey, g, b] = self.rig.pixel(&drawn, 32, 32);
                assert_eq!([g, b], [grey; 2]);
                return grey;
            }
            assert!(Instant::now() < deadline, "frame {frame} never came");
            std::thread::sleep(Duration::from_millis(2));
        }
    }

    fn all(&mut self) -> (Vec<u8>, u64) {
        let before = self.rig.misses();
        let shown = (0..30).map(|frame| self.frame(frame)).collect();
        (shown, self.rig.misses() - before)
    }

    /// Lets the host draw what it is woken for until the preview has come to rest, or `enough` of its frames are found
    /// under the names they have now. Answers how many are.
    fn fill(&mut self, enough: impl Fn(usize) -> bool) -> usize {
        let deadline = Instant::now() + Duration::from_secs(60);
        let mut last = Instant::now();
        loop {
            assert!(Instant::now() < deadline, "it never came to rest");
            if self.rig.draw_if_woken() {
                last = Instant::now();
            }
            let stage = &self.rig.stage;
            let sizes = Sizes::whole((64, 64));
            let place = |f| place_of(f, sizes, stage.placed, stage.seen_from);
            let shelf = open(&stage.shelf);
            let held = shelf.frames.as_ref().map_or(0, |cache| {
                (0..30).filter(|&f| cache.holds_place(place(f))).count()
            });
            if enough(held) || last.elapsed() > Duration::from_millis(900) {
                return held;
            }
            std::thread::sleep(Duration::from_millis(1));
        }
    }
}

impl Drop for Film {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.dir);
    }
}

#[test]
fn a_film_opened_again_shows_no_frame_of_the_file_it_read_before() {
    let _account = account();
    let mut film = Film::new("read-from");
    let (shown, first) = film.all();
    assert_eq!(shown, [0; 30]);
    assert!(first > 0);
    film.publish(720, 100);
    film.open();
    assert_eq!(film.all().0, [100; 30]);
    // each file's frames are still there
    film.choose("original", 720);
    film.open();
    assert_eq!(film.all(), (vec![0; 30], 0));
    film.choose("auto", 720);
    film.open();
    assert_eq!(film.all(), (vec![100; 30], 0));
}

/// A resting preview fills the frames with pages in one walk over the film. Those it had filled when the clip moved to a
/// proxy are owed again under their new names (#2912).
#[test]
fn a_film_with_a_page_is_filled_again_once_its_clip_is_read_from_another_file() {
    let _account = account();
    let page = r#"<Html id="page" x={8} y={8} w={16} h={16} src="page.html"/>"#;
    let mut film = Film::with("read-from-page", page);
    let stage = &mut film.rig.stage;
    stage.origin = crate::pages::serving(|_| ());
    stage.stamp = "files".into();
    stage.files = "files".into();
    stage.page_versions = [("page.html".to_owned(), 42)].into();
    film.open();
    film.fill(|held| held >= 10);
    film.publish(720, 100);
    film.fill(|held| held < 10);
    film.fill(|held| held >= 10);
    assert_eq!(film.read(), 100);
    // and back, with the frame at which it was found out not taken for filled
    film.choose("original", 720);
    assert_eq!(film.fill(|_| false), 30);
    assert_eq!(film.read(), 0);
}

/// Proxies made and chosen, the film opened again, plays and seeks in random orders: a frame shown is always one of the
/// file the clip is read from.
#[test]
fn whatever_a_clip_is_read_from_no_frame_shows_another_file() {
    let _account = account();
    for seed in 1..=8u64 {
        let mut x = seed.wrapping_mul(0x9e37_79b9_7f4a_7c15);
        let mut random = |n: usize| {
            x ^= x << 13;
            x ^= x >> 7;
            x ^= x << 17;
            (x % n as u64) as usize
        };
        let mut film = Film::new("read-from-monkey");
        let mut greys = std::collections::BTreeSet::new();
        for step in 0..120 {
            match random(10) {
                0 => film.publish(720, 100),
                1 => film.publish(540, 200),
                2 => film.choose(["auto", "original"][random(2)], [540, 720][random(2)]),
                3 => film.open(),
                4 => {
                    film.rig.stage.set_prop("playing", Some(&json!(true)));
                    (0..random(4)).for_each(|_| film.rig.draw());
                    film.rig.stage.set_prop("playing", Some(&json!(false)));
                }
                _ => {
                    let grey = film.frame(random(30));
                    assert_eq!(grey, film.read(), "seed {seed} step {step}");
                    greys.insert(grey);
                }
            }
        }
        assert!(greys.len() > 1, "seed {seed}: one file all along");
    }
}
