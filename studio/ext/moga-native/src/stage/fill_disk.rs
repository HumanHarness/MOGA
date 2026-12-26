// A resting preview fills a film that memory cannot hold: what does not fit goes to disk, each frame once.
use super::give_back::{Rig, account, frames};
use super::*;
use moga_gpu::memory::Ledger;
use std::collections::BTreeMap;
use std::time::SystemTime;

const FRAME: u64 = 64 * 64 * 4;
const FILM: usize = 60;

/// A store of at most `most` frames, letting go of those used longest ago, which counts what each was written and
/// refuses every write while `down`. A write takes longer than a frame of these takes to draw.
#[derive(Default)]
struct Shelfful {
    held: Mutex<BTreeMap<String, (SystemTime, Vec<u8>)>>,
    writes: Mutex<HashMap<String, usize>>,
    let_go: Mutex<Option<SystemTime>>,
    most: usize,
    down: bool,
}

impl Store for Shelfful {
    fn get(&self, name: &str) -> Option<Vec<u8>> {
        let mut held = self.held.lock().unwrap();
        let (used, bytes) = held.get_mut(name)?;
        *used = SystemTime::now();
        Some(bytes.clone())
    }

    fn put(&self, name: &str, bytes: &[u8]) -> bool {
        *self.writes.lock().unwrap().entry(name.into()).or_default() += 1;
        std::thread::sleep(Duration::from_millis(12));
        if self.down {
            return false;
        }
        let mut held = self.held.lock().unwrap();
        held.insert(name.into(), (SystemTime::now(), bytes.into()));
        while held.len() > self.most {
            let oldest = held.iter().min_by_key(|(_, (used, _))| *used).unwrap();
            let (name, used) = (oldest.0.clone(), oldest.1.0);
            held.remove(&name);
            let mut let_go = self.let_go.lock().unwrap();
            *let_go = Some(used).max(*let_go);
        }
        true
    }

    fn let_go(&self) -> Option<SystemTime> {
        *self.let_go.lock().unwrap()
    }
}

/// A film of two seconds that played slow, at rest on its first frame, with memory for about eight of its frames.
fn resting(store: &Arc<Shelfful>) -> Rig {
    let ledger = Ledger::shared();
    ledger.set_budget(40 * FRAME);
    let mut rig = Rig::new(64, 2);
    rig.stage.stamp = "film".into();
    rig.stage.files = "film".into();
    rig.draw();
    open(&rig.stage.shelf)
        .frames
        .as_mut()
        .unwrap()
        .keep_on_disk(store.clone(), "film");
    rig
}

/// Draws the preview as it is woken until nothing has woken it for a little longer than a rest.
fn settle(rig: &mut Rig) {
    let end = Instant::now() + Duration::from_secs(60);
    let mut last = Instant::now();
    while last.elapsed() < Duration::from_millis(900) {
        assert!(Instant::now() < end, "it never came to rest");
        if rig.draw_if_woken() {
            last = Instant::now();
        }
        std::thread::sleep(Duration::from_millis(1));
    }
}

#[test]
fn a_film_longer_than_memory_is_filled_to_disk_frame_by_frame() {
    let _account = account();
    let store = Arc::new(Shelfful {
        most: 1000,
        ..Default::default()
    });
    let mut rig = resting(&store);
    settle(&mut rig);
    assert!(frames(&rig.stage) < FILM, "memory holds it whole");
    assert_eq!(store.held.lock().unwrap().len(), FILM);
    assert!(store.writes.lock().unwrap().values().all(|&n| n == 1));
    // opened again, nothing is drawn or written anew
    drop(rig);
    let mut rig = resting(&store);
    settle(&mut rig);
    assert!(store.writes.lock().unwrap().values().all(|&n| n == 1));
    drop(rig);
    Ledger::shared().set_budget(moga_gpu::memory::DEFAULT_BUDGET);
}

/// Filling on would only trade the frames nearest the playhead for ones further on, at every rest again.
#[test]
fn a_film_longer_than_the_disk_too_is_filled_until_the_disk_lets_go_of_its_own() {
    let _account = account();
    for (most, down) in [(20, false), (1000, true)] {
        let store = Arc::new(Shelfful {
            most,
            down,
            ..Default::default()
        });
        let mut rig = resting(&store);
        for _ in 0..3 {
            settle(&mut rig);
            // a play that ends at once, and another rest
            rig.stage.rested = None;
            rig.stage.filled.clear();
            rig.stage.fill_failures = 0;
            rig.stage.waker.as_ref().unwrap().wake();
        }
        settle(&mut rig);
        let shelf = open(&rig.stage.shelf);
        let drawn = shelf.frames.as_ref().unwrap().stats().kept;
        assert!(
            drawn < FILM as u64,
            "{drawn} frames drawn with room for {most}, down {down}"
        );
        drop(shelf);
        drop(rig);
    }
    Ledger::shared().set_budget(moga_gpu::memory::DEFAULT_BUDGET);
}

/// Seeks, plays, edits, a changing budget and rests in a fixed random order. Whenever the preview has come to rest with
/// memory to work in, every frame of its film is in memory or on disk, and none was drawn by the fill that was.
#[test]
fn whatever_came_before_a_rest_fills_the_film_seed_2385() {
    let _account = account();
    let store = Arc::new(Shelfful {
        most: 1000,
        ..Default::default()
    });
    let mut rig = resting(&store);
    let films = [r#"w={8}"#, r#"w={16}"#, r#"w={(t) => 8 + 8 * t}"#].map(|w| {
        format::compile(&format!(
            r##"export default <Composition id="film" width={{64}} height={{64}} fps={{30}} duration={{2}}><Rect id="r" {w} h={{24}} fill="red"/></Composition>;"##
        ))
        .comp
    });
    let mut seed = 2385_u32;
    let mut random = |n: u32| {
        seed = seed.wrapping_mul(1664525).wrapping_add(1013904223);
        (seed >> 16) % n
    };
    let ledger = Ledger::shared();
    let mut seen = [0; 5];
    for step in 0..40 {
        let op = random(5) as usize;
        seen[op] += 1;
        match op {
            0 => rig
                .stage
                .set_prop("t", Some(&json!(f64::from(random(60)) / 30.0))),
            1 => {
                rig.stage.set_prop("playing", Some(&json!(true)));
                for _ in 0..random(12) {
                    rig.draw();
                    std::thread::sleep(Duration::from_millis(5));
                }
                rig.stage.set_prop("playing", Some(&json!(false)));
            }
            2 => {
                let film = films[random(3) as usize].clone();
                rig.stage.shown.as_mut().unwrap().session.comp = film;
                rig.stage.edited();
            }
            3 => ledger.set_budget(u64::from(random(24)) * FRAME),
            _ => ledger.set_budget(40 * FRAME),
        }
        rig.stage.waker.as_ref().unwrap().wake();
        // what is asked for next need not wait for the rest
        if random(3) == 0 {
            rig.draw();
            continue;
        }
        settle(&mut rig);
        if ledger.budget() < 40 * FRAME {
            continue;
        }
        let shelf = open(&rig.stage.shelf);
        let cache = shelf.frames.as_ref().unwrap();
        let held = store.held.lock().unwrap();
        let lacking: Vec<i64> = (0..FILM as i64)
            .filter(|&f| {
                let place = place_of(
                    f,
                    Sizes::whole((64, 64)),
                    rig.stage.placed,
                    rig.stage.seen_from,
                );
                let name = moga_gpu::frame_cache::disk::name(
                    cache.place_key(place),
                    "film",
                    64,
                    64,
                    super::give_back::FORMAT,
                );
                !cache.holds_place(place) && !held.contains_key(&name)
            })
            .collect();
        assert!(
            lacking.is_empty(),
            "step {step}, {op}: {lacking:?} are nowhere: {:?}",
            cache.stats()
        );
    }
    assert!(seen.iter().all(|&n| n > 0));
    drop(rig);
    ledger.set_budget(moga_gpu::memory::DEFAULT_BUDGET);
}
