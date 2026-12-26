// The page in a view at rest is the one of its frame, whatever the preview fills its cache with meanwhile (#2971).
use super::give_back::{Rig, account, frames};
use super::*;

const FILM: u32 = 32;

/// A film of a second, a rectangle of a colour on the left and a page on the right.
fn film(blue: u64) -> Option<format::Comp> {
    format::compile(&format!(
        r##"export default <Composition id="film" width={{{FILM}}} height={{{FILM}}} fps={{30}} duration={{1}}>
          <Rect id="r" x={{8}} y={{16}} w={{16}} h={{32}} fill="#0000{:02x}"/>
          <Html id="page" x={{24}} y={{16}} w={{16}} h={{32}} src="page.html"/>
        </Composition>;"##,
        blue * 40
    ))
    .comp
}

struct View {
    rig: Rig,
    size: u32,
    /// what is on the screen, which the view may leave there (`GpuFrame::keep`)
    on_screen: Option<wgpu::Texture>,
    left: usize,
}

impl View {
    fn new() -> Self {
        let mut rig = Rig::showing(FILM, 1, "");
        let stage = &mut rig.stage;
        stage.origin = crate::pages::serving(|_| ());
        stage.stamp = "files".into();
        stage.files = "files".into();
        stage.page_versions = [("page.html".to_owned(), 42)].into();
        let mut view = Self {
            rig,
            size: FILM,
            on_screen: None,
            left: 0,
        };
        view.edit(0);
        view
    }

    fn edit(&mut self, blue: u64) {
        self.rig.stage.shown.as_mut().unwrap().session.comp = film(blue);
        self.rig.stage.edited();
    }

    fn seek(&mut self, frame: i64) {
        let t = (frame as f64 + 0.5) / 30.;
        self.rig.stage.set_prop("t", Some(&json!(t)));
    }

    fn resize(&mut self, size: u32) {
        if size != self.size {
            self.on_screen = None;
        }
        self.size = size;
        self.rig.resize(size);
    }

    /// Draws once: the film frame whose page the view shows, or None with no page there yet.
    fn draw(&mut self) -> Option<i64> {
        match self.rig.asked(self.on_screen.is_some()) {
            Some(drawn) => self.on_screen = Some(drawn),
            None => self.left += 1,
        }
        let shown = self.on_screen.as_ref().unwrap();
        let [_, page, _] = self.rig.pixel(shown, self.size * 3 / 4, self.size / 4);
        i64::from(page).checked_sub(1).filter(|&f| f >= 0)
    }

    /// Draws until `done`, each time saying what the view shows.
    fn until(&mut self, what: &str, mut done: impl FnMut(&Self, Option<i64>) -> bool) {
        let deadline = Instant::now() + Duration::from_secs(30);
        loop {
            let page = self.draw();
            if done(self, page) {
                return;
            }
            assert!(Instant::now() < deadline, "{what}: shows {page:?}");
            std::thread::sleep(Duration::from_millis(2));
        }
    }

    /// The view at rest on `frame`, some frames around it filled.
    fn filled(frame: i64) -> Self {
        let mut view = Self::new();
        view.seek(frame);
        view.until("never filled", |v, _| frames(&v.rig.stage) >= 6);
        view
    }
}

#[test]
fn a_view_that_changes_size_shows_the_page_of_its_frame() {
    let _account = account();
    let mut view = View::filled(20);
    // not enough for a page of another scale
    view.resize(FILM + 4);
    for _ in 0..5 {
        assert_eq!(view.draw(), Some(20));
    }
}

#[test]
fn an_edit_beside_a_page_shows_the_page_of_its_frame() {
    let _account = account();
    let mut view = View::filled(20);
    view.edit(3);
    assert_eq!(view.draw(), Some(20));
}

/// Edits, sizes, seeks, plays and fills in random orders: the page shown is of a frame the playhead was at, and of the
/// one it is at once that came.
#[test]
fn whatever_is_filled_no_page_of_it_is_shown() {
    let _account = account();
    let (mut filled, mut left) = (0, 0);
    for seed in 1..=8u64 {
        let mut x = seed.wrapping_mul(0x9e37_79b9_7f4a_7c15);
        let mut random = |n: u64| {
            x ^= x << 13;
            x ^= x >> 7;
            x ^= x << 17;
            x % n
        };
        let mut view = View::new();
        let mut at = 0;
        let mut been = HashSet::from([at]);
        view.seek(at);
        for step in 0..150 {
            match random(12) {
                0 if step % 3 == 0 => {
                    at = random(30) as i64;
                    been.insert(at);
                    view.seek(at);
                }
                1 => view.edit(random(6)),
                2 | 3 => view.resize([FILM, FILM + 4, FILM + 8, 2 * FILM][random(4) as usize]),
                4 => view.until("not of its frame", |_, page| page == Some(at)),
                5 => view.rig.stage.rested = Some(Instant::now() - Duration::from_secs(1)),
                _ => std::thread::sleep(Duration::from_millis(random(4))),
            }
            let page = view.draw();
            assert!(
                page.is_none_or(|page| been.contains(&page)),
                "seed {seed} step {step}: frame {at} with the page of {page:?}"
            );
            filled = filled.max(frames(&view.rig.stage));
        }
        left += view.left;
    }
    assert!(filled > 6, "nothing was filled");
    assert!(left > 0, "no picture was left standing");
}
