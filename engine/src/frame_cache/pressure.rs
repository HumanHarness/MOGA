#[test]
fn a_frame_pruned_during_put_is_not_confirmed() {
    use disk::Store;
    let dir = std::env::temp_dir().join(format!("moga-frame-prune-{}", std::process::id()));
    std::fs::create_dir(&dir).unwrap();
    let folder = disk::Folder::new(&dir, 100);
    assert!(folder.put("a.rgba.z", &[0; 90]));
    assert!(folder.put("a.rgba.z", &[1; 90]));
    assert!(!folder.put("b.rgba.z", &[2; 101]));
    assert_eq!(folder.get("a.rgba.z"), Some(vec![1; 90]));
    std::fs::remove_dir_all(dir).unwrap();
}

#[test]
fn failed_rename_retries_on_a_memory_hit() {
    let dir = std::env::temp_dir().join(format!("moga-frame-retry-{}", std::process::id()));
    std::fs::create_dir(&dir).unwrap();
    let mut cache = FrameCache::new(Arc::new(Ledger::new(1 << 20)));
    cache.keep_on_disk(Arc::new(disk::Folder::new(&dir, 1 << 20)), "stamp-a");
    let mut gpu = renderer();
    let format = gpu.target(16, 8).format();
    let file = dir.join(disk::name(cache.place_key(SEVEN), "stamp-a", 16, 8, format));
    std::fs::create_dir(&file).unwrap();
    let mut painter = crate::Painter::new(false);
    let red = frame("#ff0000", None);
    let (_, pixels) = at_place(&mut cache, &mut gpu, &mut painter, &red, SEVEN);
    assert!(!cache.disk.as_mut().unwrap().wait_for_write());
    assert_eq!(cache.stats().disk.written, 0);
    std::fs::remove_dir(&file).unwrap();
    assert_eq!(std::fs::read_dir(&dir).unwrap().count(), 0);
    assert_eq!(
        at_place(&mut cache, &mut gpu, &mut painter, &red, SEVEN),
        (true, pixels.clone())
    );
    assert!(cache.disk.as_mut().unwrap().wait_for_write());
    assert_eq!(cache.stats().disk.written, 1);
    cache.clear();
    read_back(&mut cache, &gpu, SEVEN, format);
    assert_eq!(
        at_place(&mut cache, &mut gpu, &mut painter, &red, SEVEN),
        (true, pixels)
    );
    drop(cache);
    std::fs::remove_file(file).unwrap();
    std::fs::remove_dir(dir).unwrap();
}

#[test]
fn seeded_disk_monkey() {
    #[derive(Clone, Copy, Debug)]
    enum Op {
        Show,
        Prune,
        Reopen,
        Release,
        SwitchStamp,
    }
    use Op::*;
    let ops = [Show, Prune, Reopen, Release, SwitchStamp];
    let mut seed = 0x2284_u32;
    let store = Arc::new(TestStore::default());
    let mut cache = with_disk(&store);
    let mut gpu = renderer();
    let format = gpu.target(16, 8).format();
    let mut painter = crate::Painter::new(false);
    let stamps = ["stamp-a", "stamp-b"];
    let mut stamp = 0;
    let mut files = std::collections::HashSet::new();
    let mut seen = [false; 5];
    for step in 0..128 {
        seed = seed.wrapping_mul(1664525).wrapping_add(1013904223);
        let index = seed as usize % ops.len();
        seen[index] = true;
        let place = Place {
            at: u64::from(seed >> 30),
            film: i64::from(seed >> 30),
        };
        match ops[index] {
            Show => (),
            Prune => {
                let name = disk::name(cache.place_key(place), stamps[stamp], 16, 8, format);
                files.remove(&name);
                store.0.lock().unwrap().remove(&name);
                cache.clear();
            }
            Reopen => cache = with_disk(&store),
            Release => cache.clear(),
            SwitchStamp => {
                cache.clear();
                stamp ^= 1;
            }
        }
        cache.keep_on_disk(store.clone(), stamps[stamp]);
        let name = disk::name(cache.place_key(place), stamps[stamp], 16, 8, format);
        if !cache.holds_place(place) {
            read_back(&mut cache, &gpu, place, format);
            assert_eq!(
                cache.holds_place(place),
                files.contains(&name),
                "step {step} {:?}",
                ops[index]
            );
        }
        let red = frame("#ff0000", None);
        at_place(&mut cache, &mut gpu, &mut painter, &red, place);
        if files.insert(name) {
            assert!(cache.disk.as_mut().unwrap().wait_for_write());
        }
        assert_eq!(
            store
                .0
                .lock()
                .unwrap()
                .keys()
                .cloned()
                .collect::<std::collections::HashSet<_>>(),
            files,
            "step {step}"
        );
    }
    assert!(seen.into_iter().all(|visited| visited));
}

#[test]
#[ignore = "1800 GPU readbacks on a local disk"]
fn pressure_reopens_every_window() {
    let (adapter, device, queue) = pollster::block_on(device(None)).unwrap();
    eprintln!("adapter: {}", adapter.get_info().name);
    let mut gpu = Renderer::new(device, queue);
    let format = gpu.target(16, 8).format();
    let mut painter = crate::Painter::new(false);
    let dir = std::env::temp_dir().join(format!("moga-frame-pressure-{}", std::process::id()));
    std::fs::create_dir(&dir).unwrap();
    let store = Arc::new(disk::Folder::new(&dir, 1 << 30));
    let cache = || {
        let mut c = FrameCache::new(Arc::new(Ledger::new(2 << 20)));
        c.keep_on_disk(store.clone(), "stamp-a");
        c.set_edit(5, |_| true);
        c
    };
    let place = |film: i64| Place {
        film,
        at: film as u64,
    };
    let mut c = cache();
    let mut bytes = 0;
    let mut names = std::collections::HashSet::new();
    let mut drawn = vec![];
    // Bound the whole write pass, including any slow frames, across the 1800 readbacks.
    let deadline = std::time::Instant::now() + std::time::Duration::from_secs(180);
    for f in 0..1800 {
        let red = frame(&format!("#{:02x}0000", f % 256), None);
        drawn.push(at_place(&mut c, &mut gpu, &mut painter, &red, place(f)).1);
        let name = disk::name(c.place_key(place(f)), "stamp-a", 16, 8, format);
        assert!(
            c.disk.as_mut().unwrap().wait_for_frame(&name, deadline),
            "frame {f}"
        );
        assert!(names.insert(name.clone()));
        let metadata = dir.join(&name).metadata().unwrap();
        assert!(metadata.is_file(), "{f} {name}");
        bytes += metadata.len();
        if [481, 1058, 1206, 1501].contains(&f) {
            eprintln!("frame {f} {name}");
        }
    }
    c.tend(&gpu);
    eprintln!("writes {:?}, {bytes} bytes", c.stats().disk);
    assert!(bytes < 1 << 30);
    assert_eq!(c.stats().disk.written, 1800);
    drop(c);
    for start_frame in [0, 450, 900, 1350, 1784] {
        let mut c = cache();
        c.ledger = Arc::new(Ledger::new(16 * 512 * HEADROOM / (HEADROOM - 1) + 1));
        let start = std::time::Instant::now();
        for f in start_frame..start_frame + 16 {
            c.want(&gpu, place(f), (16, 8, format));
        }
        while c.reading_back() {
            assert!(start.elapsed().as_secs() < 10);
            c.tend(&gpu);
            std::thread::sleep(std::time::Duration::from_millis(2));
        }
        let blue = frame("#0000ff", None);
        for f in start_frame..start_frame + 16 {
            let (hit, px) = at_place(&mut c, &mut gpu, &mut painter, &blue, place(f));
            assert!(hit);
            assert_eq!(px, drawn[f as usize]);
        }
        c.tend(&gpu);
        eprintln!("disk {:?}, hits {}", c.stats().disk, c.stats().hits);
        assert_eq!(c.stats().disk.read, 16);
        assert_eq!(c.stats().disk.written, 0);
        assert_eq!(c.stats().frames, 16);
        let extra = if start_frame == 0 { 16 } else { 0 };
        c.want(&gpu, place(extra), (16, 8, format));
        while c.reading_back() {
            assert!(start.elapsed().as_secs() < 10);
            c.tend(&gpu);
            std::thread::sleep(std::time::Duration::from_millis(2));
        }
        assert!(c.holds_place(place(extra)));
        assert_eq!(c.stats().disk.read, 17);
        assert_eq!(c.stats().frames, 16);
        c.clear();
        read_back(&mut c, &gpu, place(extra), format);
        assert!(c.holds_place(place(extra)));
        assert_eq!(c.stats().disk.read, 18);
        c.clear();
        c.keep_on_disk(store.clone(), "stamp-b");
        read_back(&mut c, &gpu, place(extra), format);
        assert!(!c.holds_place(place(extra)));
        assert_eq!(c.stats().disk.missed, 1);
        eprintln!(
            "at {start_frame}, after pressure, release and stamp change: {:?}",
            c.stats().disk
        );
        drop(c);
        let files: Vec<_> = std::fs::read_dir(&dir).unwrap().flatten().collect();
        assert!(files.iter().all(|f| f.path().extension().unwrap() == "z"));
        assert_eq!(
            files
                .iter()
                .map(|f| f.file_name().into_string().unwrap())
                .collect::<std::collections::HashSet<_>>(),
            names
        );
    }
    std::fs::remove_dir_all(dir).unwrap();
}

#[test]
fn full_window_persists_paint_and_admits_a_disk_hit() {
    let store = Arc::new(TestStore::default());
    let mut gpu = renderer();
    let format = gpu.target(16, 8).format();
    let mut painter = crate::Painter::new(false);
    let red = frame("#ff0000", None);
    let mut cache = with_disk(&store);
    cache
        .ledger
        .set_budget(64 * 512 * HEADROOM / (HEADROOM - 1) + 1);
    for film in 0..65 {
        let place = Place {
            at: film as u64,
            film,
        };
        at_place(&mut cache, &mut gpu, &mut painter, &red, place);
        assert!(cache.holds_place(place), "paint refused frame {film}");
        assert!(cache.disk.as_mut().unwrap().wait_for_write());
    }
    assert_eq!(store.0.lock().unwrap().len(), 65);
    let first = Place { at: 0, film: 0 };
    assert!(!cache.holds_place(first));
    read_back(&mut cache, &gpu, first, format);
    assert!(cache.holds_place(first));
    assert!(cache.ledger.peak() <= cache.ledger.budget());
}

#[test]
fn full_window_uploads_over_a_resident() {
    let store = Arc::new(TestStore::default());
    let mut gpu = renderer();
    let format = gpu.target(16, 8).format();
    let mut painter = crate::Painter::new(false);
    let red = frame("#ff0000", None);
    let mut cache = with_disk(&store);
    let tail = Place { at: 100, film: 100 };
    at_place(&mut cache, &mut gpu, &mut painter, &red, tail);
    assert!(cache.disk.as_mut().unwrap().wait_for_write());
    cache.clear();
    cache
        .ledger
        .set_budget(64 * 512 * HEADROOM / (HEADROOM - 1) + 1);
    for film in 0..64 {
        let place = Place {
            at: film as u64,
            film,
        };
        at_place(&mut cache, &mut gpu, &mut painter, &red, place);
        assert!(cache.disk.as_mut().unwrap().wait_for_write());
    }
    read_back(&mut cache, &gpu, tail, format);
    assert!(cache.holds_place(tail));
}

#[test]
fn idle_retries_after_a_higher_priority_charge_leaves() {
    let store = Arc::new(TestStore::default());
    let mut cache = with_disk(&store);
    let ledger = cache.ledger.clone();
    let mut gpu = renderer();
    let mut painter = crate::Painter::new(false);
    // The frame fits but its padded readback does not.
    ledger.set_budget(8192);
    let pressure = ledger.charge(Class::Now, 4096);
    at_place(
        &mut cache,
        &mut gpu,
        &mut painter,
        &frame("#ff0000", None),
        SEVEN,
    );
    assert_eq!(cache.stats().disk.deferred, 1);
    assert!(cache.maintain(&gpu).is_some());
    assert_eq!(cache.stats().disk.pending_writes, 0);
    drop(pressure);
    assert!(cache.maintain(&gpu).is_none());
    assert!(cache.disk.as_mut().unwrap().wait_for_write());
    assert_eq!(cache.stats().disk.retried, 1);
    assert!(ledger.peak() <= ledger.budget());
    drop(cache);
    assert_eq!(ledger.used(), 0);
}

#[test]
fn window_seed_2385() {
    let mut seed = 2385_u32;
    let mut gpu = renderer();
    let format = gpu.target(16, 8).format();
    let mut painter = crate::Painter::new(false);
    let store = Arc::new(TestStore::default());
    let mut cache = with_disk(&store);
    let mut stamp = "stamp-a";
    let mut film = 0;
    let mut edit = 5;
    let mut seen = [false; 8];
    for n in 0..192 {
        seed = seed.wrapping_mul(1664525).wrapping_add(1013904223);
        let action = (seed >> 29) as usize;
        seen[action] = true;
        match action {
            0 => film = (film + 1) % 80,
            1 => film = i64::from(seed % 80),
            2 => edit = 6,
            3 => edit = 5,
            4 => {
                stamp = if stamp == "stamp-a" {
                    "stamp-b"
                } else {
                    "stamp-a"
                }
            }
            5 => {
                let ledger = cache.ledger.clone();
                cache = with_disk(&store);
                assert_eq!(ledger.held(Class::Later), 0);
            }
            6 => cache.clear(),
            _ => cache.give_way(),
        }
        cache.set_edit(edit, |_| true);
        cache.keep_on_disk(store.clone(), stamp);
        cache.playhead(film, film + 15);
        let place = |film: i64| Place {
            at: film as u64,
            film,
        };
        for i in film..film + 32 {
            cache.want(&gpu, place(i), (16, 8, format));
        }
        assert!(cache.stats().disk.pending_reads <= 16);
        let colour = if stamp == "stamp-a" {
            if edit == 5 { "#ff0000" } else { "#00ff00" }
        } else if edit == 5 {
            "#0000ff"
        } else {
            "#ffffff"
        };
        let expected = frame(colour, None);
        let (hit, px) = at_place(&mut cache, &mut gpu, &mut painter, &expected, place(film));
        let mut reference = FrameCache::new(Arc::new(Ledger::new(1 << 20)));
        let (_, want) = at_place(
            &mut reference,
            &mut gpu,
            &mut painter,
            &expected,
            place(film),
        );
        assert_eq!(px, want, "seed 2385 step {n}, action {action}, hit {hit}");
        assert!(cache.stats().disk.pending_writes <= disk::IN_FLIGHT);
    }
    assert!(seen.into_iter().all(|op| op));
}

/// With room in the budget and on the GPU, whole frames stop at their own limit: the film's rest is on the disk, and
/// comes back from there without taking the window's frames.
#[test]
fn whole_frames_stop_at_their_limit_and_the_rest_comes_from_disk() {
    let store = Arc::new(TestStore::default());
    let mut cache = with_disk(&store);
    let mut gpu = renderer();
    let format = gpu.target(16, 8).format();
    let mut painter = crate::Painter::new(false);
    let each = cache.cost((16, 8, format));
    let ledger = cache.ledger.clone();
    ledger.size_frames(24 * each * 8);
    let place = |film: i64| Place {
        at: film as u64,
        film,
    };
    let red = frame("#ff0000", None);
    for film in 0..96 {
        cache.playhead(film, film + 15);
        at_place(&mut cache, &mut gpu, &mut painter, &red, place(film));
        assert!(cache.disk.as_mut().unwrap().wait_for_write());
        assert!(ledger.frames() <= ledger.frames_most());
    }
    let most = ledger.frames_most();
    assert!(ledger.frames() + each > most, "{} of {most}", ledger.frames());
    assert!(ledger.used() < ledger.fills_to() / 2, "the budget has room");
    // dragged back to where nothing is in memory
    let gone = (0..80).find(|f| !cache.holds_place(place(*f))).unwrap();
    cache.playhead(gone, gone + 15);
    for film in gone..gone + 16 {
        cache.want(&gpu, place(film), (16, 8, format));
    }
    let end = std::time::Instant::now() + std::time::Duration::from_secs(10);
    while cache.reading_back() {
        assert!(std::time::Instant::now() < end);
        cache.tend(&gpu);
        assert!(ledger.frames() <= ledger.frames_most());
        std::thread::sleep(std::time::Duration::from_millis(1));
    }
    assert!((gone..gone + 16).all(|f| cache.holds_place(place(f))));
}

/// A play longer than memory leaves every frame on the disk, though the writer falls behind now and then: a write put
/// off is made as soon as it can be, not at the next rest, when its frame may be gone.
#[test]
fn a_play_longer_than_memory_leaves_every_frame_on_the_disk() {
    use std::sync::{Condvar, Mutex};
    use std::time::{Duration, Instant};
    /// Writes nothing while it is held.
    #[derive(Default)]
    struct Held(TestStore, Mutex<bool>, Condvar);
    impl Held {
        fn hold(&self, held: bool) {
            *self.1.lock().unwrap() = held;
            self.2.notify_all();
        }
    }
    impl disk::Store for Held {
        fn get(&self, name: &str) -> Option<Vec<u8>> {
            self.0.get(name)
        }
        fn put(&self, name: &str, bytes: &[u8]) -> bool {
            drop(self.2.wait_while(self.1.lock().unwrap(), |held| *held));
            self.0.put(name, bytes)
        }
    }
    let store = Arc::new(Held::default());
    let mut cache = FrameCache::new(Arc::new(Ledger::new(1 << 20)));
    cache.keep_on_disk(store.clone(), "stamp-a");
    cache.verify_writes();
    let mut gpu = renderer();
    let mut painter = crate::Painter::new(false);
    let size = (16, 8, gpu.target(16, 8).format());
    let ledger = cache.ledger.clone();
    ledger.size_frames(32 * cache.cost(size) * 8);
    let end = Instant::now() + Duration::from_secs(60);
    for film in 0..160 {
        // for less time than memory holds, and the writer keeps up the rest of the time, however slow the machine
        let held = (8..20).contains(&(film % 40));
        store.hold(held);
        // the display shows each frame four times
        for _ in 0..4 {
            cache.playhead(film, film + 15);
            cache.give_way();
            cache.tend(&gpu);
            let red = frame(&format!("#{:02x}0000", film + 1), None);
            let at = film as u64;
            at_place(&mut cache, &mut gpu, &mut painter, &red, Place { at, film });
            while !held && cache.stats().disk.pending_writes > 0 {
                assert!(Instant::now() < end, "{:?}", cache.stats());
                cache.tend(&gpu);
                std::thread::sleep(Duration::from_millis(1));
            }
        }
    }
    let kept = |film: i64| {
        let at = film as u64;
        let key = cache.place_key(Place { at, film });
        cache.kept.contains_key(&key)
            || disk::Store::get(&*store, &disk::name(key, "stamp-a", 16, 8, size.2)).is_some()
    };
    let lost: Vec<_> = (0..160).filter(|f| !kept(*f)).collect();
    assert!(cache.stats().evicted > 0 && cache.stats().disk.skipped > 0);
    assert!(lost.is_empty(), "nowhere: {lost:?}, {:?}", cache.stats());
}

/// What the driver takes for a frame is what is counted, from the first one made on: more than its pixels.
#[test]
fn a_frame_is_counted_at_what_the_driver_takes_for_it() {
    let mut cache = FrameCache::new(Arc::new(Ledger::new(1 << 20)));
    cache.measure = |_, texture| Some(u64::from(texture.width() * texture.height()) * 6);
    let mut gpu = renderer();
    let mut painter = crate::Painter::new(false);
    let size = (16, 8, gpu.target(16, 8).format());
    let pixels = cache.cost(size);
    let ledger = cache.ledger.clone();
    ledger.size_frames(8 * 8 * pixels);
    let red = frame("#ff0000", None);
    for film in 0..12 {
        let at = film as u64;
        at_place(&mut cache, &mut gpu, &mut painter, &red, Place { at, film });
    }
    assert!(cache.cost(size) > pixels);
    let frames = cache.stats().frames as u64;
    assert_eq!(ledger.frames(), frames * cache.cost(size));
    assert!(frames > 0 && ledger.frames() <= ledger.frames_most());
    drop(cache);
    assert_eq!((ledger.frames(), ledger.used()), (0, 0));
}

#[test]
fn a_loop_preserves_its_start_instead_of_reading_the_entire_film_again() {
    let store = Arc::new(TestStore::default());
    let mut cache = with_disk(&store);
    let mut gpu = renderer();
    let mut painter = crate::Painter::new(false);
    let red = frame("#ff0000", None);
    cache
        .ledger
        .set_budget(64 * 512 * HEADROOM / (HEADROOM - 1) + 1);
    for film in 0..96 {
        cache.playhead(film, film + 15);
        at_place(
            &mut cache,
            &mut gpu,
            &mut painter,
            &red,
            Place {
                at: film as u64,
                film,
            },
        );
        assert!(cache.disk.as_mut().unwrap().wait_for_write());
    }
    assert_eq!(cache.stats().frames, 64);
    for film in 0..63 {
        assert!(cache.holds_place(Place {
            at: film as u64,
            film
        }));
    }
    assert!(cache.holds_place(Place { at: 95, film: 95 }));
}

#[test]
fn retiring_a_blocked_read_releases_every_grant_without_upload() {
    use std::sync::{Mutex, mpsc};
    use std::time::{Duration, Instant};
    struct Block {
        entered: mpsc::Sender<()>,
        release: Mutex<mpsc::Receiver<()>>,
        store: TestStore,
    }
    impl disk::Store for Block {
        fn get(&self, name: &str) -> Option<Vec<u8>> {
            self.entered.send(()).unwrap();
            self.release
                .lock()
                .unwrap()
                .recv_timeout(Duration::from_secs(5))
                .unwrap();
            self.store.get(name)
        }
        fn put(&self, name: &str, bytes: &[u8]) -> bool {
            self.store.put(name, bytes)
        }
    }
    let mut gpu = renderer();
    let format = gpu.target(16, 8).format();
    let mut painter = crate::Painter::new(false);
    for action in ["seek", "edit", "stamp", "close"] {
        let (entered, rx) = mpsc::channel();
        let (tx, release) = mpsc::channel();
        let store = Arc::new(Block {
            entered,
            release: Mutex::new(release),
            store: TestStore::default(),
        });
        let ledger = Arc::new(Ledger::new(1 << 20));
        let mut c = FrameCache::new(ledger.clone());
        c.keep_on_disk(store.clone(), "a");
        c.playhead(0, 15);
        at_place(
            &mut c,
            &mut gpu,
            &mut painter,
            &frame("#ff0000", None),
            SEVEN,
        );
        assert!(c.disk.as_mut().unwrap().wait_for_write());
        c.clear();
        c.playhead(0, 15);
        c.want(&gpu, SEVEN, (16, 8, format));
        rx.recv_timeout(Duration::from_secs(2)).unwrap();
        for i in 8..108 {
            c.want(&gpu, Place {
                    film: i,
                    at: i as u64,
                },
                (16, 8, format),
            );
        }
        assert_eq!(c.stats().disk.pending_reads, 16);
        let start = Instant::now();
        match action {
            "seek" => c.playhead(100, 115),
            "edit" => c.set_edit(42, |_| true),
            "stamp" => c.keep_on_disk(store.clone(), "b"),
            _ => {}
        }
        let mut cache = Some(c);
        if action == "close" {
            drop(cache.take())
        }

        tx.send(()).unwrap();
        if let Some(mut c) = cache {
            while c.reading_back() {
                c.tend(&gpu);
                assert!(start.elapsed() < Duration::from_secs(3));
                std::thread::sleep(Duration::from_millis(1));
            }
            assert!(!c.holds_place(SEVEN));
            assert_eq!(c.stats().disk.uploaded, 0);
        }
        while ledger.used() > 0 && start.elapsed() < Duration::from_secs(3) {
            std::thread::sleep(Duration::from_millis(1));
        }
        assert_eq!(ledger.used(), 0);
        assert!(rx.try_recv().is_err());
    }
}

#[test]
fn paused_window_seed_2386() {
    let gpu = renderer();
    use std::sync::mpsc::channel;
    let mut seed = 2386u32;
    let mut seen = [false; 6];
    let store = Arc::new(TestStore::default());
    for _ in 0..96 {
        seed = seed.wrapping_mul(1664525).wrapping_add(1013904223);
        let action = (seed >> 16) as usize % 6;
        seen[action] = true;
        let mut cache = with_disk(&store);
        let ledger = cache.ledger.clone();
        let (tx, rx) = channel();
        cache.pause_reads(Some(7), move || {
            let _ = tx.send(());
        });
        cache.playhead(0, 15);
        let block = ledger.charge(Class::Now, ledger.budget() - 512);
        let size = (16, 8, wgpu::TextureFormat::Rgba8Unorm);
        for i in 0..128 {
            let place = Place {
                at: i % 24,
                film: (i % 24) as i64,
            };
            cache.want(&gpu, place, size);
            cache.want(&gpu, place, size);
        }
        assert_eq!(cache.stats().disk.pending_reads, 16);
        assert_eq!(cache.stats().disk.yielded, 1);
        assert!(!cache.reading_back());
        assert_eq!(ledger.held(Class::Ahead), 0);
        match action {
            0 => cache.playhead(99, 114),
            1 => cache.set_edit(42, |_| true),
            2 => cache.keep_on_disk(store.clone(), "new"),
            3 => cache.pause_reads(Some(8), || {}),
            4 => cache.pause_reads(None, || {}),
            _ => {
                drop(cache);
                drop(block);
                assert!(rx.try_recv().is_err());
                assert_eq!(ledger.used(), 0);
                continue;
            }
        }
        drop(block);
        assert!(rx.try_recv().is_err());
        assert_eq!(cache.stats().disk.pending_reads, 0);
        assert_eq!(cache.stats().disk.uploaded, 0);
        assert_eq!(ledger.used(), 0);
    }
    assert_eq!(seen, [true; 6]);
}

#[test]
fn a_fresh_window_samples_one_read_and_reconsiders_after_a_change() {
    use std::time::Duration;
    let store = Arc::new(TestStore::default());
    let mut c = with_disk(&store);
    let gpu = renderer();
    let size = (16, 8, wgpu::TextureFormat::Rgba8Unorm);
    let place = |film| Place {
        at: film as u64,
        film,
    };
    c.playhead(0, 15);
    c.draws.insert(0, Some(Duration::from_millis(1)));
    for i in 1..=15 {
        c.want(&gpu, place(i), size);
    }
    assert_eq!(c.stats().disk.pending_reads, 1);
    c.last_read = Some(1);
    c.reuse_cost = Some(Duration::from_millis(6));
    c.playhead(1, 16);
    for i in 2..=16 {
        c.want(&gpu, place(i), size);
    }
    assert_eq!(c.stats().disk.pending_reads, 1);
    c.playhead(2, 17);
    c.draws.insert(2, Some(Duration::from_millis(15)));
    assert!(c.prefer_draw(3));
    c.playhead(3, 18);
    c.draws.insert(3, Some(Duration::from_millis(15)));
    for i in 4..=18 {
        c.want(&gpu, place(i), size);
    }
    assert_eq!(c.stats().disk.pending_reads, 16);
}

#[test]
fn a_sample_expires_and_never_predicts_across_media_edits_or_seeks() {
    use std::time::Duration;
    let store = Arc::new(TestStore::default());
    let mut cache = with_disk(&store);
    cache.playhead(0, 15);
    cache.draws.insert(0, Some(Duration::from_millis(1)));
    cache.last_read = Some(1);
    cache.reuse_cost = Some(Duration::from_millis(8));
    assert!(cache.prefer_draw(2));
    cache.playhead(33, 48);
    assert!(!cache.prefer_draw(34));
    cache.draws.insert(33, Some(Duration::from_millis(1)));
    cache.last_read = Some(1);
    assert!(!cache.prefer_draw(34));
    assert!(cache.prefer_draw(35));
    cache.draws.insert(33, None);
    assert!(!cache.prefer_draw(35));
    cache.draws.insert(33, Some(Duration::from_millis(1)));
    cache.set_edit(12, |_| true);
    assert!(!cache.prefer_draw(35));
}

#[test]
fn redraw_checks_before_copying_and_repairs_only_missing_or_corrupt_files() {
    use std::time::{Duration, Instant};
    let mut gpu = renderer();
    let format = gpu.target(16, 8).format();
    let mut painter = crate::Painter::new(false);
    let store = Arc::new(TestStore::default());
    let mut run = |stamp: &str, edit: u128, expected: u64| {
        let mut c = with_disk(&store);
        c.keep_on_disk(store.clone(), stamp);
        c.set_edit(edit, |_| true);
        c.verify_writes();
        c.playhead(0, 15);
        let key = c.place_key(SEVEN);
        let name = disk::name(key, stamp, 16, 8, format);
        at_place(
            &mut c,
            &mut gpu,
            &mut painter,
            &frame("#ff0000", None),
            SEVEN,
        );
        assert_eq!(c.stats().disk.readbacks, 0);
        let until = Instant::now() + Duration::from_secs(5);
        loop {
            c.tend(&gpu);
            c.maintain(&gpu);
            let d = c.stats().disk;
            if d.pending_reads + d.pending_writes + d.deferred == 0 {
                break;
            }
            assert!(Instant::now() < until, "{d:?}");
            std::thread::sleep(Duration::from_millis(1));
        }
        let d = c.stats().disk;
        assert_eq!(
            (d.readbacks, d.written, d.verified, d.uploaded),
            (expected, expected, 1 - expected, 0)
        );
        let bytes = store.0.lock().unwrap()[&name].clone();
        assert!(crate::baked::decode_bands(&name, &bytes, 512).is_ok());
        let ledger = c.ledger.clone();
        drop(c);
        assert_eq!(ledger.used(), 0);
        name
    };
    let original = run("a", 5, 1);
    for _ in 0..3 {
        run("a", 5, 0);
    }
    store.0.lock().unwrap().remove(&original);
    run("a", 5, 1);
    store
        .0
        .lock()
        .unwrap()
        .insert(original.clone(), vec![1; 13]);
    run("a", 5, 1);
    assert_ne!(original, run("b", 5, 1));
    assert_ne!(original, run("a", 6, 1));
    run("a", 5, 0);
}

#[test]
fn a_blocked_reader_skips_obsolete_queued_frames_and_recovers_the_next_window() {
    use std::sync::{Mutex, mpsc};
    use std::time::{Duration, Instant};
    struct Slow {
        names: mpsc::Sender<String>,
        release: Mutex<mpsc::Receiver<()>>,
        first: std::sync::atomic::AtomicBool,
    }
    impl disk::Store for Slow {
        fn get(&self, name: &str) -> Option<Vec<u8>> {
            self.names.send(name.to_owned()).unwrap();
            if self.first.swap(false, std::sync::atomic::Ordering::Relaxed) {
                self.release
                    .lock()
                    .unwrap()
                    .recv_timeout(Duration::from_secs(5))
                    .unwrap();
            }
            Some(crate::baked::encode(name, &[255; 512], 16))
        }
        fn put(&self, _: &str, _: &[u8]) -> bool {
            panic!("valid file overwritten")
        }
    }
    let gpu = renderer();
    let format = gpu.target(16, 8).format();
    let (names, rx) = mpsc::channel();
    let (tx, release) = mpsc::channel();
    let ledger = Arc::new(Ledger::new(1 << 20));
    let mut c = FrameCache::new(ledger.clone());
    c.keep_on_disk(
        Arc::new(Slow {
            names,
            release: Mutex::new(release),
            first: true.into(),
        }),
        "a",
    );
    c.verify_writes();
    let place = |film: i64| Place {
        film,
        at: film as u64,
    };
    let file = |i| disk::name(c.place_key(place(i)), "a", 16, 8, format);
    let expected: Vec<_> = (0..3).chain(16..29).map(file).collect();
    c.playhead(0, 15);
    for i in 0..16 {
        c.want(&gpu, place(i), (16, 8, format));
    }
    let first = rx.recv_timeout(Duration::from_secs(2)).unwrap();
    for i in 1..=16 {
        c.playhead(i, i + 15);
    }
    assert_eq!(c.stats().disk.pending_reads, 3);
    for i in 16..32 {
        c.want(&gpu, place(i), (16, 8, format));
    }
    assert_eq!(c.stats().disk.pending_reads, 16);
    tx.send(()).unwrap();
    let until = Instant::now() + Duration::from_secs(3);
    while c.reading_back() {
        c.tend(&gpu);
        assert!(Instant::now() < until);
        std::thread::sleep(Duration::from_millis(1));
    }
    assert_eq!(
        std::iter::once(first)
            .chain(rx.try_iter())
            .collect::<Vec<_>>(),
        expected
    );
    assert_eq!(c.stats().disk.uploaded, 13);
    assert_eq!(c.stats().disk.cancelled, 16);
    for i in 0..29 {
        assert_eq!(c.holds_place(place(i)), i >= 16);
    }
    drop(c);
    assert_eq!(ledger.used(), 0);
}

#[test]
fn a_small_folder_rechecks_pruned_files_before_repair() {
    use disk::Store;
    use std::time::{Duration, Instant, SystemTime};
    let mut gpu = renderer();
    let mut painter = crate::Painter::new(false);
    let dir = std::env::temp_dir().join(format!("moga-window-prune-{}", std::process::id()));
    std::fs::create_dir(&dir).unwrap();
    let make = |budget| Arc::new(disk::Folder::new(&dir, budget));
    let mut c = FrameCache::new(Arc::new(Ledger::new(1 << 20)));
    let name = disk::name(c.place_key(SEVEN), "a", 16, 8, gpu.target(16, 8).format());
    let bytes = crate::baked::encode(&name, &[255; 512], 16);
    let budget = bytes.len() as u64 * 3 / 2;
    let store = make(budget);
    assert!(store.put(&name, &bytes));
    std::fs::File::options()
        .write(true)
        .open(dir.join(&name))
        .unwrap()
        .set_modified(SystemTime::UNIX_EPOCH)
        .unwrap();
    assert!(store.put("other.rgba.z", &bytes));
    assert!(store.get(&name).is_none());
    std::fs::File::options()
        .write(true)
        .open(dir.join("other.rgba.z"))
        .unwrap()
        .set_modified(SystemTime::UNIX_EPOCH)
        .unwrap();
    c.keep_on_disk(store.clone(), "a");
    c.verify_writes();
    at_place(
        &mut c,
        &mut gpu,
        &mut painter,
        &frame("#ffffff", None),
        SEVEN,
    );
    let until = Instant::now() + Duration::from_secs(5);
    while c.reading_back() || c.stats().disk.pending_writes > 0 || c.stats().disk.deferred > 0 {
        c.tend(&gpu);
        c.maintain(&gpu);
        assert!(Instant::now() < until);
        std::thread::sleep(Duration::from_millis(1));
    }
    assert_eq!(c.stats().disk.written, 1);
    assert!(crate::baked::decode_bands(&name, &store.get(&name).unwrap(), 512).is_ok());
    assert!(store.get("other.rgba.z").is_none());
    drop(c);
    std::fs::remove_dir_all(dir).unwrap();
}

/// A draw that costs less than a read is not written, takes no kept frame's place, and is shown as it is drawn; one
/// that costs more is written and takes the place of a frame just passed.
#[test]
fn only_a_frame_dearer_to_draw_than_to_read_is_written_or_takes_a_place() {
    use std::time::Duration;
    let mut gpu = renderer();
    let mut painter = crate::Painter::new(false);
    let red = frame("#ff0000", None);
    for (draw, dear) in [(1, false), (20, true)] {
        let store = Arc::new(TestStore::default());
        let mut c = with_disk(&store);
        // room for twelve frames, or for four and the copy of one on its way to disk
        c.ledger.set_budget(12 * 512 * HEADROOM / (HEADROOM - 1) + 1);
        c.reuse_cost = Some(Duration::from_millis(7));
        let mut shown = vec![];
        for film in 0..24 {
            let place = Place {
                at: film as u64,
                film,
            };
            c.playhead(film, film);
            c.last_read = Some(film);
            c.draws.insert(film, Some(Duration::from_millis(draw)));
            shown.push(at_place(&mut c, &mut gpu, &mut painter, &red, place).1);
            while c.stats().disk.pending_writes > 0 {
                c.disk.as_mut().unwrap().wait_for_write();
            }
        }
        assert!(shown.iter().all(|p| *p == shown[0]));
        let first = Place { at: 0, film: 0 };
        assert_eq!(c.stats().disk.readbacks > 0, dear);
        assert_eq!(c.stats().evicted > 0, dear);
        assert!(dear || c.holds_place(first));
    }
}

/// Read back all the way, a heavy film has no draw near its playhead any more: it is read on, not drawn every so
/// often to see what that costs.
#[test]
fn a_heavy_film_read_back_is_never_drawn_for_its_cost() {
    use std::time::Duration;
    let mut c = with_disk(&Arc::new(TestStore::default()));
    c.playhead(0, 15);
    c.draws.insert(0, Some(Duration::from_millis(36)));
    for head in 0..240 {
        c.playhead(head, head + 15);
        c.last_read = Some(head);
        c.reuse_cost = Some(Duration::from_millis(12));
        assert!((head + 1..=head + 15).all(|film| !c.prefer_draw(film)));
    }
}

/// Reads slowed by whatever else the machine does do not make a heavy frame look cheap to draw; a disk that stays
/// slow does. One quick read among slower ones does not make a light frame worth a file either.
#[test]
fn a_few_odd_reads_do_not_change_where_frames_come_from() {
    use std::time::Duration;
    let ms = Duration::from_millis;
    let film = |draw: u64| {
        let mut c = with_disk(&Arc::new(TestStore::default()));
        c.playhead(0, 15);
        c.draws.insert(0, Some(ms(draw)));
        c.last_read = Some(0);
        c
    };
    let mut heavy = film(36);
    for _ in 0..READS {
        heavy.note_reuse(ms(12));
    }
    for _ in 0..READS / 2 {
        assert!(heavy.worth_writing(Some(0)) && !heavy.prefer_draw(1));
        heavy.note_reuse(ms(80));
    }
    for _ in 0..READS / 2 {
        heavy.note_reuse(ms(80));
    }
    assert!(!heavy.worth_writing(Some(0)) && heavy.prefer_draw(1));

    let mut light = film(8);
    light.note_reuse(ms(10));
    for read in [10, 7, 10, 9, 7, 10, 9] {
        light.note_reuse(ms(read));
        assert!(!light.worth_writing(Some(0)) && light.prefer_draw(1));
    }
}

/// A file that is not there costs the cache none of its frames: the reader gives its grant back as it finds out, not
/// the next draw.
#[test]
fn a_missing_file_lets_no_frame_go() {
    let mut gpu = renderer();
    let mut painter = crate::Painter::new(false);
    let red = frame("#ff0000", None);
    let size = (16, 8, gpu.target(16, 8).format());
    let mut c = with_disk(&Arc::new(TestStore::default()));
    let place = |film: i64| Place {
        at: film as u64,
        film,
    };
    c.ledger.set_budget(32 * FrameCache::frame_bytes(size));
    for film in 0..64 {
        at_place(&mut c, &mut gpu, &mut painter, &red, place(film));
        assert!(c.disk.as_mut().unwrap().wait_for_write());
    }
    c.playhead(100, 115);
    // full, with a read's worth free in the headroom
    let left = c.ledger.fills_to() - c.ledger.used();
    let _clips = c.ledger.charge(Class::Now, left);
    let held = c.kept.len();
    let (tell, answered) = std::sync::mpsc::channel();
    let tell = std::sync::Mutex::new(tell);
    c.pause_reads(Some(7), move || {
        let _ = tell.lock().unwrap().send(());
    });
    c.want(&gpu, place(101), size);
    let disk = c.disk.as_mut().unwrap();
    disk.dispatch();
    assert!(disk.reading());
    answered
        .recv_timeout(std::time::Duration::from_secs(5))
        .unwrap();
    c.give_way();
    assert!(held > 0 && c.kept.len() == held);
}

/// Playing, a draw that has to paint its frame takes in none read ahead, and any other takes in one: the slowest
/// draws would have the most to upload as well. Paused, all come at once.
#[test]
fn a_draw_takes_in_one_frame_ahead_and_none_when_it_paints() {
    use std::time::{Duration, Instant};
    let store = Arc::new(TestStore::default());
    let mut gpu = renderer();
    let mut painter = crate::Painter::new(false);
    let red = frame("#ff0000", None);
    let size = (16, 8, gpu.target(16, 8).format());
    let place = |film: i64| Place {
        at: film as u64,
        film,
    };
    let mut first = with_disk(&store);
    for film in 1..4 {
        at_place(&mut first, &mut gpu, &mut painter, &red, place(film));
        assert!(first.disk.as_mut().unwrap().wait_for_write());
    }
    drop(first);
    for paused in [false, true] {
        let mut c = with_disk(&store);
        if paused {
            c.pause_reads(Some(7), || {});
        }
        c.playhead(0, 15);
        for film in 1..4 {
            c.want(&gpu, place(film), size);
        }
        let held = |c: &FrameCache| (1..4).filter(|&f| c.holds_place(place(f))).count();
        // all three read, whatever a draw then takes in
        let until = Instant::now() + Duration::from_secs(5);
        while c.disk.as_ref().unwrap().waiting_to_show() + held(&c) < 3 {
            c.tend(&gpu);
            assert!(Instant::now() < until);
            std::thread::sleep(Duration::from_millis(1));
        }
        if paused {
            assert_eq!(held(&c), 3);
            continue;
        }
        c.tend(&gpu);
        assert_eq!(held(&c), 0, "taken in by a draw that paints");
        at_place(&mut c, &mut gpu, &mut painter, &red, place(0));
        for taken in 1..4 {
            c.tend(&gpu);
            assert_eq!(held(&c), taken);
        }
        assert!(!c.reading_back());
    }
}

/// A film played from disk is not paced by a frame it had to draw before (#3145): the frames ahead that the disk has
/// count as kept though only one is taken in a draw, and those it lacks count as drawn once the reader has looked.
#[test]
fn a_film_on_disk_plays_at_its_rate_after_a_frame_was_drawn() {
    use crate::playback::FrameCosts;
    use std::time::{Duration, Instant};
    let store = Arc::new(TestStore::default());
    let mut gpu = renderer();
    let mut painter = crate::Painter::new(false);
    let red = frame("#ff0000", None);
    let size = (16, 8, gpu.target(16, 8).format());
    let place = |film: i64| Place {
        at: film as u64,
        film,
    };
    let mut first = with_disk(&store);
    for film in 1..40 {
        at_place(&mut first, &mut gpu, &mut painter, &red, place(film));
        assert!(first.disk.as_mut().unwrap().wait_for_write());
    }
    drop(first);
    // a frame drawn, at two and a half frames' time, and one shown from the cache
    let mut costs = FrameCosts::default();
    costs.observe(false, 0.04, 60.0);
    costs.observe(true, 0.001, 60.0);
    let aim = |c: &FrameCache, head: i64| {
        costs.aim(
            (head + 1..=head + 15).filter_map(|f| c.comes_kept(place(f), size)),
            60.0,
        )
    };
    let settle = |c: &mut FrameCache, head: i64| {
        c.playhead(head, head + 15);
        for f in head + 1..=head + 15 {
            c.want(&gpu, place(f), size);
        }
        let until = Instant::now() + Duration::from_secs(5);
        while c.disk.as_ref().unwrap().waiting_to_show() == 0 {
            c.tend(&gpu);
            assert!(Instant::now() < until);
            std::thread::sleep(Duration::from_millis(1));
        }
    };
    let mut c = with_disk(&store);
    settle(&mut c, 0);
    let held = (1..=15).filter(|&f| c.holds_place(place(f))).count();
    assert!(held < 15, "all of them held: nothing was still to come");
    assert_eq!(aim(&c, 0), 1.0);
    // another film: none of its frames is on disk
    let mut c = with_disk(&Arc::new(TestStore::default()));
    c.playhead(0, 15);
    let until = Instant::now() + Duration::from_secs(5);
    while aim(&c, 0) == 1.0 {
        for f in 1..=15 {
            c.want(&gpu, place(f), size);
        }
        c.tend(&gpu);
        assert!(Instant::now() < until, "frames to be drawn slow nothing");
        std::thread::sleep(Duration::from_millis(1));
    }
}

/// A frame that takes another's place is drawn, or read, into its texture; short of memory, a frame let go gives its
/// texture back.
#[test]
fn a_frame_takes_the_texture_of_the_one_it_replaces() {
    let store = Arc::new(TestStore::default());
    let mut c = with_disk(&store);
    let mut gpu = renderer();
    let mut painter = crate::Painter::new(false);
    let red = frame("#ff0000", None);
    c.ledger
        .set_budget(12 * 512 * HEADROOM / (HEADROOM - 1) + 1);
    let mut seen: Vec<wgpu::Texture> = vec![];
    for film in 0..12 {
        c.playhead(film, film);
        let place = Place {
            at: film as u64,
            film,
        };
        at_place(&mut c, &mut gpu, &mut painter, &red, place);
        while c.stats().disk.pending_writes > 0 {
            c.disk.as_mut().unwrap().wait_for_write();
        }
        let texture = c.kept[&c.place_key(place)].texture.clone();
        if !seen.contains(&texture) {
            seen.push(texture);
        }
    }
    assert!(c.stats().evicted > 0);
    assert_eq!(seen.len(), c.stats().frames);
    let budget = c.ledger.budget();
    c.ledger.set_budget(budget / 4);
    c.give_way();
    assert!(c.stats().frames < seen.len());
    assert!(c.spare.is_none());
}

/// A write put off is dropped once its frame turns out cheap to draw, so a view at rest does not come back for it.
#[test]
fn a_write_put_off_is_dropped_when_the_frame_is_cheap() {
    use std::time::Duration;
    let store = Arc::new(TestStore::default());
    let mut c = with_disk(&store);
    let mut gpu = renderer();
    let mut painter = crate::Painter::new(false);
    c.playhead(0, 0);
    at_place(&mut c, &mut gpu, &mut painter, &frame("#ff0000", None), SEVEN);
    c.disk.as_mut().unwrap().wait_for_write();
    let key = c.place_key(SEVEN);
    c.disk.as_mut().unwrap().retry.insert(key);
    c.reuse_cost = Some(Duration::from_millis(7));
    c.draws.insert(0, Some(Duration::from_millis(1)));
    assert!(c.maintain(&gpu).is_none());
    assert_eq!(c.stats().disk.deferred, 0);
}

/// Playing for the first time, a cache learns what a draw costs from the GPU and what a read costs from a file it
/// has just written, with no frame of it shown from disk.
#[test]
fn a_first_play_learns_both_costs() {
    use std::time::{Duration, Instant};
    let store = Arc::new(TestStore::default());
    let mut c = with_disk(&store);
    let mut gpu = renderer();
    let mut painter = crate::Painter::new(false);
    let red = frame("#ff0000", None);
    let until = Instant::now() + Duration::from_secs(10);
    let mut film = 0;
    while c.draws.is_empty() || c.reuse_cost.is_none() {
        assert!(Instant::now() < until, "{:?}", c.stats());
        c.playhead(film, film + 15);
        c.tend(&gpu);
        c.time_redraw(Instant::now());
        let place = Place {
            at: film as u64,
            film,
        };
        at_place(&mut c, &mut gpu, &mut painter, &red, place);
        film += 1;
        std::thread::sleep(Duration::from_millis(5));
    }
    assert_eq!(c.stats().disk.uploaded, 0);
    assert!(c.stats().disk.verified > 0);
}

/// A paused host draws only when `maintain` asks for another turn or the cache wakes it. Returns the turns it took.
fn rest(cache: &mut FrameCache, gpu: &Renderer, woken: &std::sync::mpsc::Receiver<()>) -> usize {
    use std::time::Duration;
    let mut turns = 0;
    while turns < 100 {
        turns += 1;
        cache.tend(gpu);
        if cache.maintain(gpu).is_none() && woken.recv_timeout(Duration::from_millis(300)).is_err() {
            break;
        }
    }
    turns
}

#[test]
fn a_paused_view_short_of_memory_rests_until_a_deferred_write_fits() {
    use std::sync::mpsc::channel;
    // the room comes back as a charge given back, or as a larger budget
    for grow in [false, true] {
        let store = Arc::new(TestStore::default());
        let mut cache = with_disk(&store);
        let ledger = cache.ledger.clone();
        let full = ledger.budget();
        let mut gpu = renderer();
        let mut painter = crate::Painter::new(false);
        let (tx, woken) = channel();
        cache.pause_reads(Some(7), move || {
            let _ = tx.send(());
        });
        cache.playhead(0, 0);
        // the frame fits, the copy that would write it does not
        let tight = 2 * disk::Disk::write_bytes(16, 8);
        let mut block = Some(ledger.charge(Class::Now, tight - tight / HEADROOM - 512));
        ledger.set_budget(tight);
        at_place(
            &mut cache,
            &mut gpu,
            &mut painter,
            &frame("#ff0000", None),
            SEVEN,
        );
        assert!(cache.holds_place(SEVEN));
        assert_eq!(cache.stats().disk.deferred, 1);
        let turns = rest(&mut cache, &gpu, &woken);
        assert!(turns <= 2, "{turns} draws at rest with nothing to do");
        assert_eq!(cache.stats().disk.written, 0);
        if grow {
            ledger.set_budget(full);
        } else {
            block.take();
        }
        let turns = rest(&mut cache, &gpu, &woken);
        assert!(turns <= 4, "{turns} draws to write one frame");
        while cache.stats().disk.pending_writes > 0 {
            assert!(cache.disk.as_mut().unwrap().wait_for_write());
        }
        assert_eq!(cache.stats().disk.written, 1);
        assert_eq!(cache.stats().disk.deferred, 0);
        drop(cache);
        drop(block);
        assert_eq!(ledger.used(), 0);
    }
}

#[test]
fn a_full_write_queue_wakes_a_paused_view_when_a_write_ends() {
    use std::sync::{Mutex, mpsc::channel};
    use std::time::Duration;
    struct Held(Mutex<std::sync::mpsc::Receiver<()>>, TestStore);
    impl disk::Store for Held {
        fn get(&self, name: &str) -> Option<Vec<u8>> {
            self.1.get(name)
        }
        fn put(&self, name: &str, bytes: &[u8]) -> bool {
            let _ = self.0.lock().unwrap().recv_timeout(Duration::from_secs(5));
            self.1.put(name, bytes)
        }
    }
    let (go, held) = channel();
    let store = Arc::new(Held(Mutex::new(held), TestStore::default()));
    let mut cache = FrameCache::new(Arc::new(Ledger::new(1 << 20)));
    cache.keep_on_disk(store.clone(), "a");
    let mut gpu = renderer();
    let mut painter = crate::Painter::new(false);
    let (tx, woken) = channel();
    cache.pause_reads(Some(7), move || {
        let _ = tx.send(());
    });
    cache.playhead(0, 15);
    let red = frame("#ff0000", None);
    for film in 0..disk::IN_FLIGHT as i64 + 2 {
        let place = Place {
            at: film as u64,
            film,
        };
        at_place(&mut cache, &mut gpu, &mut painter, &red, place);
    }
    assert_eq!(cache.stats().disk.deferred, 2);
    let turns = rest(&mut cache, &gpu, &woken);
    assert!(
        turns <= 2,
        "{turns} draws while every write waits on the store"
    );
    for _ in 0..disk::IN_FLIGHT + 2 {
        go.send(()).unwrap();
    }
    let turns = rest(&mut cache, &gpu, &woken);
    assert!(turns < 12, "{turns} draws for two writes");
    assert_eq!(cache.stats().disk.deferred, 0);
    while cache.stats().disk.pending_writes > 0 {
        assert!(cache.disk.as_mut().unwrap().wait_for_write());
    }
    assert_eq!(store.1.0.lock().unwrap().len(), disk::IN_FLIGHT + 2);
}

/// Seeks, plays, pauses, edits, a changing budget and a slow store in a fixed random order. Every picture is the one of
/// its film frame and edit; at rest the view stops drawing, short of memory or not, and with room again every write
/// put off is made.
#[test]
fn rest_and_pressure_seed_2386() {
    rest_and_pressure(2386, false);
}

/// The same with a host that asks for its whole window at each draw, a woken one too.
#[test]
fn rest_and_pressure_asking_at_every_draw_seed_2386() {
    rest_and_pressure(2386, true);
}

/// `SEEDS=1..40 cargo test --release --lib rest_and_pressure_over_seeds -- --ignored --nocapture`
#[test]
#[ignore = "minutes long: a sweep to run when the disk tier's waits change"]
fn rest_and_pressure_over_seeds() {
    let seeds = std::env::var("SEEDS").unwrap();
    let (first, last) = seeds.split_once("..").unwrap();
    for seed in first.parse().unwrap()..last.parse().unwrap() {
        for again in [false, true] {
            rest_and_pressure(seed, again);
        }
    }
}

fn rest_and_pressure(of: u32, again: bool) {
    use std::sync::{Mutex, mpsc::channel};
    use std::time::Duration;
    #[derive(Default)]
    struct Slow(TestStore, Mutex<u32>);
    impl disk::Store for Slow {
        fn get(&self, name: &str) -> Option<Vec<u8>> {
            self.0.get(name)
        }
        fn put(&self, name: &str, bytes: &[u8]) -> bool {
            let n = {
                let mut n = self.1.lock().unwrap();
                *n += 1;
                *n
            };
            // every fifth write is slow and every seventh fails
            if n % 5 == 0 {
                std::thread::sleep(Duration::from_millis(12));
            }
            n % 7 != 0 && self.0.put(name, bytes)
        }
    }
    const FILM: i64 = 40;
    let mut seed = of;
    let mut random = |n: u32| {
        seed = seed.wrapping_mul(1664525).wrapping_add(1013904223);
        (seed >> 16) % n
    };
    let store = Arc::new(Slow::default());
    let ledger = Arc::new(Ledger::new(1 << 16));
    let mut cache = FrameCache::new(ledger.clone());
    cache.keep_on_disk(store, "a");
    cache.verify_writes();
    let mut gpu = renderer();
    let mut painter = crate::Painter::new(false);
    let size = (16, 8, gpu.target(16, 8).format());
    let (tx, woken) = channel();
    let (mut film, mut playing, mut edit, mut block) = (0i64, false, 0u32, None);
    let place = |film: i64| Place {
        at: film as u64,
        film,
    };
    let mut seen = [false; 10];
    let mut expected = HashMap::new();
    // as the stage's `PausedRead`: a wake does not ask again for what the pause asked for
    let mut asked = None;
    for step in 0..400 {
        let op = random(10) as usize;
        seen[op] = true;
        match op {
            0 => film = i64::from(random(FILM as u32)),
            1 => playing = true,
            2 => playing = false,
            3 => {
                edit = random(4);
                cache.set_edit(u128::from(edit), |_| true);
            }
            4 => ledger.set_budget(u64::from(random(24)) * 1024),
            5 => ledger.set_budget(1 << 16),
            6 => {
                drop(block.take());
                block = Some(ledger.charge(Class::Now, u64::from(random(60)) * 1024));
            }
            // the whole frames' own limit, from none to more than the film
            8 => ledger.size_frames(u64::from(random(24)) * 1024 * 8),
            9 => ledger.size_frames(u64::MAX),
            _ => block = None,
        }
        let mut turn = |cache: &mut FrameCache, film: i64, playing: bool| {
            let tx = tx.clone();
            let paused = (!playing).then(|| cache.place_key(place(film)));
            cache.pause_reads(paused, move || {
                let _ = tx.send(());
            });
            cache.playhead(film, (film + 15).min(FILM - 1));
            cache.give_way();
            cache.tend(&gpu);
            let colour = format!("#{:02x}{:02x}80", film * 6, edit * 60);
            let picture = frame(&colour, None);
            let want = expected
                .entry((film, edit))
                .or_insert_with(|| {
                    let mut plain = FrameCache::new(Arc::new(Ledger::new(1 << 20)));
                    at_place(&mut plain, &mut gpu, &mut painter, &picture, place(film)).1
                })
                .clone();
            let (hit, px) = at_place(cache, &mut gpu, &mut painter, &picture, place(film));
            assert_eq!(
                px, want,
                "seed {of} step {step} op {op} film {film} hit {hit}"
            );
            assert!(
                ledger.frames() <= ledger.frames_most(),
                "seed {of} step {step} op {op}: {} of {}",
                ledger.frames(),
                ledger.frames_most()
            );
            if again || paused.is_none() || paused != asked {
                for f in film..(film + 15).min(FILM) {
                    cache.want(&gpu, place(f), size);
                }
            }
            asked = paused;
            // seconds later is a rest
            !playing
                && cache
                    .maintain(&gpu)
                    .is_some_and(|wait| wait < Duration::from_secs(1))
        };
        if playing {
            turn(&mut cache, film, true);
            film = (film + 1) % FILM;
            continue;
        }
        let mut turns = 0;
        loop {
            turns += 1;
            assert!(
                turns < 200,
                "seed {of} step {step} op {op}: never rests, {} of {} held: {:?}",
                ledger.used(),
                ledger.budget(),
                cache.stats()
            );
            while woken.try_recv().is_ok() {}
            if !turn(&mut cache, film, false)
                && woken.recv_timeout(Duration::from_millis(40)).is_err()
            {
                break;
            }
        }
        if block.is_none() && ledger.budget() == 1 << 16 {
            let d = cache.stats().disk;
            assert_eq!(d.deferred, 0, "seed {of} step {step} op {op}: {d:?}");
        }
    }
    assert!(seen.into_iter().all(|op| op));
    drop(cache);
    drop(block);
    // reads on their way as a play ends give their room back as they finish: a view never waits for its reader
    let end = std::time::Instant::now() + Duration::from_secs(5);
    while ledger.used() > 0 {
        assert!(std::time::Instant::now() < end, "seed {of}: {} held", ledger.used());
        std::thread::sleep(Duration::from_millis(1));
    }
}

/// A cache with one frame in its store and none in memory, beside a charge that leaves room to read it but not to keep it.
fn no_room_to_keep(
    gpu: &mut Renderer,
    paused: bool,
) -> (
    FrameCache,
    crate::memory::Charge,
    std::sync::mpsc::Receiver<()>,
) {
    let store = Arc::new(TestStore::default());
    let mut painter = crate::Painter::new(false);
    let mut cache = with_disk(&store);
    at_place(&mut cache, gpu, &mut painter, &frame("#ff0000", None), SEVEN);
    assert!(cache.disk.as_mut().unwrap().wait_for_write());
    cache.clear();
    let (tx, woken) = std::sync::mpsc::channel();
    let place = paused.then_some(7);
    cache.pause_reads(place, move || {
        let _ = tx.send(());
    });
    cache.playhead(SEVEN.film, SEVEN.film + 15);
    let budget = 64 * 512;
    cache.ledger.set_budget(budget);
    let block = cache
        .ledger
        .charge(Class::Now, budget - budget / HEADROOM - 256);
    (cache, block, woken)
}

#[test]
fn a_frame_there_is_no_room_to_keep_is_not_read_at_every_draw() {
    use std::time::Duration;
    let mut gpu = renderer();
    let size = (16, 8, gpu.target(16, 8).format());
    for paused in [false, true] {
        let (mut cache, block, _woken) = no_room_to_keep(&mut gpu, paused);
        let turn = |cache: &mut FrameCache| {
            cache.give_way();
            cache.tend(&gpu);
            cache.want(&gpu, SEVEN, size);
            std::thread::sleep(Duration::from_millis(5));
        };
        for _ in 0..40 {
            turn(&mut cache);
        }
        let read = cache.stats().disk.read;
        assert_eq!(read, 0, "paused {paused}: read {read} times and thrown away");
        drop(block);
        for _ in 0..40 {
            turn(&mut cache);
        }
        assert!(cache.holds_place(SEVEN), "paused {paused}: never read");
        assert_eq!(cache.stats().disk.read, 1);
    }
}

/// NSH draws nothing of a hidden window: what its reads hold goes back without a draw, and is read again later.
#[test]
fn a_view_nobody_draws_gives_back_a_frame_read() {
    use std::time::Duration;
    let mut gpu = renderer();
    let size = (16, 8, gpu.target(16, 8).format());
    let (mut cache, block, woken) = no_room_to_keep(&mut gpu, true);
    drop(block);
    while woken.try_recv().is_ok() {}
    let ledger = cache.ledger.clone();
    cache.want(&gpu, SEVEN, size);
    woken.recv_timeout(Duration::from_secs(5)).unwrap();
    assert!(ledger.held(Class::Ahead) > 0);
    cache.give_back_reads();
    assert!(ledger.held(Class::Ahead) > 0, "given back with room left");
    // another process asks for memory
    ledger.set_budget(512);
    cache.give_way();
    cache.give_back_reads();
    assert_eq!(ledger.used(), 0);
    assert!(woken.try_recv().is_err());
    ledger.set_budget(64 * 512);
    for _ in 0..2 {
        // woken for the room, then for the read
        woken.recv_timeout(Duration::from_secs(5)).unwrap();
        cache.tend(&gpu);
    }
    assert!(cache.holds_place(SEVEN));
}

/// Room for a write and none for the reads ahead of it, whose check of the file waits behind them.
#[test]
fn a_write_that_fits_does_not_wait_for_reads_that_do_not() {
    let mut gpu = renderer();
    let size = (16, 8, gpu.target(16, 8).format());
    let (mut cache, block, woken) = no_room_to_keep(&mut gpu, true);
    cache.verify_writes();
    let mut painter = crate::Painter::new(false);
    drop(block);
    let budget = 128 * 512;
    cache.ledger.set_budget(budget);
    // one frame short of what the cache fills
    let _block = cache
        .ledger
        .charge(Class::Now, budget - budget / HEADROOM - 512);
    cache.want(&gpu, SEVEN, size);
    assert!(!cache.reading_back());
    let place = Place {
        at: 8,
        film: SEVEN.film + 1,
    };
    let picture = frame("#00ff00", None);
    at_place(&mut cache, &mut gpu, &mut painter, &picture, place);
    let turns = rest(&mut cache, &gpu, &woken);
    assert!(turns < 6, "{turns} draws");
    while cache.stats().disk.pending_writes > 0 {
        assert!(cache.disk.as_mut().unwrap().wait_for_write());
    }
    let disk = cache.stats().disk;
    assert_eq!((disk.written, disk.deferred), (2, 0), "{disk:?}");
}

/// Another process's account moves the budget several times a second: a write put off is still made in the end.
#[test]
fn a_write_woken_in_vain_is_tried_again_later() {
    use std::time::Duration;
    let store = Arc::new(TestStore::default());
    let mut cache = with_disk(&store);
    let ledger = cache.ledger.clone();
    let mut gpu = renderer();
    let mut painter = crate::Painter::new(false);
    cache.pause_reads(Some(7), || {});
    cache.playhead(0, 0);
    let write = disk::Disk::write_bytes(16, 8);
    let tight = 2 * write;
    let block = ledger.charge(Class::Now, tight - tight / HEADROOM - 512);
    ledger.set_budget(tight);
    at_place(
        &mut cache,
        &mut gpu,
        &mut painter,
        &frame("#ff0000", None),
        SEVEN,
    );
    let mut woken = 0;
    let wait = loop {
        if let Some(wait) = cache.maintain(&gpu) {
            break wait;
        }
        assert!(cache.disk.as_ref().unwrap().write_waits());
        // room for a moment, gone before the view draws
        ledger.set_budget(tight + write);
        ledger.set_budget(tight);
        woken += 1;
        assert!(woken < 20, "woken in vain for good");
    };
    assert!(wait > Duration::from_secs(1), "{wait:?}");
    drop(block);
    assert!(cache.maintain(&gpu).is_none());
    assert!(cache.disk.as_mut().unwrap().wait_for_write());
    assert_eq!(cache.stats().disk.written, 1);
}

/// Without a stamp nothing says which files a frame shows: it is neither written nor read, and a store in use is let go.
#[test]
fn a_frame_with_no_stamp_never_reaches_the_disk() {
    let store = Arc::new(TestStore::default());
    let slot = Arc::new(disk::DiskSlot::default());
    let mut gpu = renderer();
    let mut painter = crate::Painter::new(false);
    let red = frame("#ff0000", None);
    let mut cache = FrameCache::new(Arc::new(Ledger::new(1 << 20)));
    slot.attach(&mut cache, || store.clone(), "");
    at_place(&mut cache, &mut gpu, &mut painter, &red, SEVEN);
    assert!(cache.disk.is_none());
    cache.clear();
    slot.attach(&mut cache, || store.clone(), "a");
    at_place(&mut cache, &mut gpu, &mut painter, &red, SEVEN);
    assert!(cache.disk.as_mut().unwrap().wait_for_write());
    // the server stopped answering: what is drawn from here on is not known to be of any files
    cache.clear();
    slot.attach(&mut cache, || store.clone(), "");
    at_place(&mut cache, &mut gpu, &mut painter, &red, SEVEN);
    drop(cache);
    assert_eq!(store.0.lock().unwrap().len(), 1);
}

/// How much of each pass of a 4K film comes from the cache, drawn and kept on this GPU at 24 frames a second: with its
/// budget whole from the start, and joined to the device's account. `POOL_GIB` is the account (half the machine).
/// `POOL_GIB=4 FILM_SECONDS=10 cargo test --release --lib passes_of_a_4k_film -- --ignored --nocapture`
#[test]
#[ignore = "needs gigabytes of video memory and runs in real time"]
fn passes_of_a_4k_film() {
    use std::time::{Duration, Instant};
    let number = |name: &str| std::env::var(name).unwrap().parse::<usize>().unwrap();
    let pool = (number("POOL_GIB") as u64) << 30;
    let frames = number("FILM_SECONDS") * 24;
    let film: Vec<Frame> = (0..frames)
        .map(|n| {
            serde_json::from_value(json!({
                "width": 3840, "height": 2160, "ground": "#203040",
                "items": [{"kind":"box","place":{"x":n,"y":n},"w":900,"h":500,"fill":"#ff8800"}],
            }))
            .unwrap()
        })
        .collect();
    for joined in [false, true] {
        let ledger = Arc::new(Ledger::new(pool));
        let home = std::env::temp_dir().join(format!("moga-4k-passes-{}", std::process::id()));
        let account = joined
            .then(|| crate::memory::device::Device::start(ledger.clone(), &home, pool, "window"));
        std::thread::sleep(Duration::from_millis(500));
        let mut gpu = renderer();
        let mut painter = crate::Painter::new(false);
        let mut cache = FrameCache::new(ledger.clone());
        let target = gpu.target(3840, 2160);
        let view = target.create_view(&Default::default());
        for pass in 1..=3 {
            let start = Instant::now();
            let mut hits = 0;
            for (n, frame) in film.iter().enumerate() {
                cache.give_way();
                let key = key_of(frame, &mut painter);
                if cache.show(&mut gpu, key, None, &view) {
                    hits += 1;
                } else {
                    let (prims, _) = painter.paint(frame);
                    let whole = painted_whole(&painter, &prims);
                    cache.draw(&mut gpu, key, None, &prims, whole, &view);
                }
                let due = start + Duration::from_secs_f64((n + 1) as f64 / 24.0);
                std::thread::sleep(due.saturating_duration_since(Instant::now()));
            }
            println!(
                "joined {joined} pass {pass}: {hits}/{frames} hits ({}%), {} MiB kept in {:.1} s",
                100 * hits / frames,
                ledger.used() >> 20,
                start.elapsed().as_secs_f64()
            );
        }
        drop(cache);
        drop(account);
        let _ = std::fs::remove_dir_all(home);
    }
}
