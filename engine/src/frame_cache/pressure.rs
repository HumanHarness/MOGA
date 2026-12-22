#[test]
fn a_frame_pruned_during_put_is_not_confirmed() {
    use disk::Store;
    let dir = std::env::temp_dir().join(format!("moga-frame-prune-{}", std::process::id()));
    std::fs::create_dir(&dir).unwrap();
    let folder = disk::Folder::new(&dir, 100);
    assert!(folder.put("a.rgba.z", &[0; 90]));
    assert!(folder.put("a.rgba.z", &[1; 90]));
    assert!(!folder.put("b.rgba.z", &[2; 101]));
    std::fs::remove_dir(dir).unwrap();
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
        assert!(!c.holds_place(place(extra)));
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
                let key = content_key(frame, "", &painter.working).unwrap();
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
