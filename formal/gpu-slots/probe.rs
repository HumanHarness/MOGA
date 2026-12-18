// Compiled next to the checkout's Slot, Target and layout in a temporary module by check.mjs.
pub fn observe() {
    // An effect resolving an sRGB source needs both textures live until the draw finishes.
    let mut encoded = Target::pending(1);
    encoded.blend_space = BlendSpace::Srgb;
    encoded.area = [0., 0., 256., 256.];
    let linear = encoded.linear();
    let mut live = [Target::frame(256, 256), encoded, linear, linear.scratch()];
    plan(&mut live);
    assert_eq!(live[1].srgb(), 1.);
    assert_eq!(live[2].srgb(), 0.);
    assert_eq!(
        live.map(|t| t.slot)
            .into_iter()
            .collect::<HashSet<_>>()
            .len(),
        4
    );

    for (height, batched) in [(63., false), (127., false), (127., true)] {
        let mut targets = vec![Target::frame(256, 256)];
        for depth in 1..=3 {
            for area in [
                [1., 1., 63., 63.],
                [1., 1., 127., height],
                [0., 0., 256., 256.],
            ] {
                let mut layer = Target::pending(depth);
                layer.area = area;
                if batched && area[2] == 127. {
                    layer.batch = Some([[64, 64]; 4]);
                }
                targets.extend([layer, layer.scratch()]);
            }
        }
        plan(&mut targets);

        // Give equal keys the same integer exactly as the renderer's HashMap<Slot, Surface> does.
        let mut slots = HashMap::new();
        let mut id = |t: &Target| {
            let next = slots.len() + 1;
            *slots.entry(t.slot).or_insert(next)
        };
        let frame = id(&targets[0]);
        let rows: Vec<Vec<_>> = targets[1..]
            .chunks_exact(6)
            .map(|row| {
                row.chunks_exact(2)
                    .map(|pair| [id(&pair[0]), id(&pair[1])])
                    .collect()
            })
            .collect();
        println!("[{frame}, {rows:?}]");
    }

    // Touching edges, one pixel of overlap and repeated positions in both axes.
    let tiles = [
        [10, 10, 70, 70],
        [70, 10, 130, 70],
        [130, 10, 190, 70],
        [190, 10, 250, 70],
        [10, 70, 70, 130],
        [69, 10, 129, 70],
        [10, 69, 70, 129],
    ];
    let pixels = 60 * 60;
    let mut runs = Vec::new();
    let bounds = tiles.map(|tile| tile.map(|x| x as f32));
    let mut pending: Vec<_> = bounds
        .iter()
        .enumerate()
        .map(|(i, &a)| (vec![i + 1], a))
        .collect();
    while let Some((run, batch)) = pending.pop() {
        if run.len() < 4 {
            for (i, &next) in bounds.iter().enumerate() {
                if let Some(joined) = fits([512; 2], batch, next, pixels * (run.len() + 1) as u64) {
                    let mut longer = run.clone();
                    longer.push(i + 1);
                    pending.push((longer, joined));
                }
            }
        }
        if run.len() > 1 {
            runs.push(run);
        }
    }
    println!("[{tiles:?}, {runs:?}]");
}
