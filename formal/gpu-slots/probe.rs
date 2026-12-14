// Compiled next to the checkout's Slot, Target and layout in a temporary module by check.mjs.
pub fn observe() {
    for height in [63., 127.] {
        let mut targets = vec![Target::frame(256, 256)];
        for depth in 1..=3 {
            for area in [
                [1., 1., 63., 63.],
                [1., 1., 127., height],
                [0., 0., 256., 256.],
            ] {
                let mut layer = Target::pending(depth);
                layer.area = area;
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
}
