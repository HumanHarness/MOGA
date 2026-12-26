// A still view whose picture stays the same is not drawn again for what the preview does meanwhile (#2743): frames filled
// ahead, pages saved, the cache written to disk.
use super::give_back::{Rig, account, frames};
use super::*;

/// The rig's view as NSH shows it: what it submitted last, until the view has no area.
struct Screen {
    rig: Rig,
    shows: Option<wgpu::Texture>,
    /// frames that reached the screen
    drawn: usize,
}

impl Screen {
    /// Two seconds of film, a bar that grows, with every frame worth filling.
    fn new() -> Self {
        let bar =
            r##"<Rect id="r" x={(t) => 16 * t} y={16} w={(t) => 32 * t} h={32} fill="#ffffff"/>"##;
        Self {
            rig: Rig::showing(32, 2, bar),
            shows: None,
            drawn: 0,
        }
    }

    fn draw(&mut self) {
        if let Some(drawn) = self.rig.asked(self.shows.is_some()) {
            self.shows = Some(drawn);
            self.drawn += 1;
        }
    }

    fn seek(&mut self, frame: i64) {
        let t = (frame as f64 + 0.5) / 30.;
        self.rig.stage.set_prop("t", Some(&json!(t)));
    }

    /// Whether each of the row's pixels is as the film has it at `frame`.
    fn shows(&self, frame: i64) -> bool {
        let shown = self.shows.as_ref().expect("the view is empty");
        let ends = 32. * frame as f64 / 30.;
        [2, 6, 10, 14, 18, 22, 26, 30].iter().all(|&x| {
            // an edge's own pixel is neither
            (f64::from(x) + 0.5 - ends).abs() < 1.5
                || (self.rig.pixel(shown, x, 8)[0] > 128) == (f64::from(x) < ends)
        })
    }
}

#[test]
fn a_still_view_is_drawn_once_while_the_film_is_filled() {
    let _account = account();
    let mut screen = Screen::new();
    screen.seek(20);
    let deadline = Instant::now() + Duration::from_secs(30);
    while frames(&screen.rig.stage) < 60 {
        assert!(Instant::now() < deadline, "never filled");
        screen.draw();
        std::thread::sleep(Duration::from_millis(2));
    }
    assert!(screen.shows(20));
    // the first, and once more if it was not kept as it was drawn
    assert!(screen.drawn <= 2, "{} draws of one picture", screen.drawn);
}

/// Seeks, plays, edits, folds and fills in random orders: a view with area shows its frame after each draw.
#[test]
fn whatever_the_preview_does_a_view_shows_its_picture() {
    let _account = account();
    let (mut asked, mut drawn) = (0, 0);
    for seed in 1..=12u64 {
        let mut x = seed.wrapping_mul(0x9e37_79b9_7f4a_7c15);
        let mut random = |n: u64| {
            x ^= x << 13;
            x ^= x >> 7;
            x ^= x << 17;
            x % n
        };
        let mut screen = Screen::new();
        let mut at = 0;
        screen.seek(at);
        for step in 0..150 {
            match random(12) {
                0 => {
                    at = random(60) as i64;
                    screen.seek(at);
                }
                // folded away: NSH clears it, and does not tell
                1 => screen.shows = None,
                2 => {
                    screen.rig.stage.set_prop("playing", Some(&json!(true)));
                    (0..=random(3)).for_each(|_| screen.draw());
                    screen.rig.stage.set_prop("playing", Some(&json!(false)));
                    screen.seek(at);
                }
                3 => {
                    // a font added: every frame kept goes
                    screen.rig.stage.files = format!("fonts {}", random(3));
                    screen.rig.stage.restamp();
                }
                4 => screen.rig.stage.rested = Some(Instant::now() - Duration::from_secs(1)),
                5 => {
                    let shelf = screen.rig.stage.shelf.clone();
                    open(&shelf).give_back();
                }
                _ => {}
            }
            asked += 1;
            screen.draw();
            assert!(screen.shows(at), "seed {seed} step {step}: not frame {at}");
        }
        drawn += screen.drawn;
    }
    assert!(drawn < asked, "nothing was ever left standing");
}
