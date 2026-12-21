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
    let instance = wgpu::Instance::default();
    let (adapter, device, queue) = pollster::block_on(device(&instance, None)).unwrap();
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
            c.want(place(f), (16, 8, format));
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
        c.want(place(extra), (16, 8, format));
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
    assert!(cache.maintain(&gpu));
    assert_eq!(cache.stats().disk.pending_writes, 0);
    drop(pressure);
    assert!(!cache.maintain(&gpu));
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
            cache.want(place(i), (16, 8, format));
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
#[ignore = "needs a GPU adapter"]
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
        c.want(SEVEN, (16, 8, format));
        rx.recv_timeout(Duration::from_secs(2)).unwrap();
        for i in 8..108 {
            c.want(
                Place {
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
            cache.want(place, size);
            cache.want(place, size);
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
