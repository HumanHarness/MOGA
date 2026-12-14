//! The work-in-parallel seam (docs/decisions/web.md, section 9): work that splits runs on threads where the platform
//! has them. Natively `std::thread`. On the web (a Wasm build without shared memory) there are none, so the same work
//! runs one piece after another on the calling thread, and a worker that would run on its own is not started (its
//! caller decodes as asked instead); a pool of web workers with buffers transferred is the web's next step.

/// Whether work can run on threads of its own here: a clip decoded ahead, a clip opened off the drawing thread.
pub fn threads() -> bool {
    !cfg!(target_arch = "wasm32")
}

/// How many threads work can usefully split over here: 1 where there are none.
pub fn available() -> usize {
    if !threads() {
        return 1;
    }
    std::thread::available_parallelism().map_or(4, |n| n.get())
}

/// Runs `f` on each job, at once on threads of their own where there are threads, and answers the results in order.
pub fn each<T: Send, R: Send>(jobs: Vec<T>, f: impl Fn(T) -> R + Sync) -> Vec<R> {
    if available() == 1 || jobs.len() < 2 {
        return jobs.into_iter().map(f).collect();
    }
    let f = &f;
    std::thread::scope(|scope| {
        let handles: Vec<_> = jobs
            .into_iter()
            .map(|j| scope.spawn(move || f(j)))
            .collect();
        handles.into_iter().map(|h| h.join().unwrap()).collect()
    })
}

/// Starts `work` on a thread of its own, named `name`; an error where there are no threads.
pub fn spawn(
    name: String,
    work: impl FnOnce() + Send + 'static,
) -> Result<std::thread::JoinHandle<()>, String> {
    if !threads() {
        return Err(format!("{name}: no threads here"));
    }
    std::thread::Builder::new()
        .name(name)
        .spawn(work)
        .map_err(|e| e.to_string())
}

/// On both targets: natively `cargo test --lib parallel`; on the web `cargo test --target wasm32-unknown-unknown --lib
/// parallel` with wasm-bindgen-test-runner (Node), where a baked frame's chunks run one after another and Zstandard is
/// the Wasm build of zstd-sys.
#[cfg(test)]
mod tests {
    use super::*;
    use crate::baked::{self, Decoder, Steps};
    use crate::clock;

    #[cfg_attr(not(target_arch = "wasm32"), test)]
    #[cfg_attr(target_arch = "wasm32", wasm_bindgen_test::wasm_bindgen_test)]
    fn work_split_over_threads_answers_each_result_in_order() {
        let got = each((0..32u64).collect(), |n| (0..=n).sum::<u64>());
        assert_eq!(got, (0..32u64).map(|n| n * (n + 1) / 2).collect::<Vec<_>>());
    }

    /// A baked frame ops/preview-rgba.ts wrote, its chunks dealt over [`each`], decodes to the same pixels as on one
    /// thread; and the clock seam does not panic.
    const NAME: &str = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.rgba.z";
    const BYTES: &[u8] = include_bytes!(
        "../fixture/baked/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.rgba.z"
    );

    #[cfg_attr(not(target_arch = "wasm32"), test)]
    #[cfg_attr(target_arch = "wasm32", wasm_bindgen_test::wasm_bindgen_test)]
    fn a_baked_frame_decodes_the_same_with_its_chunks_spread_over_the_seam() {
        let size = 64 * 40 * 4;
        let started = clock::Instant::now();
        let whole = baked::decode(NAME, BYTES, size).unwrap();
        let frame = baked::open(NAME, BYTES, size).unwrap();
        let lanes = available().clamp(1, frame.chunks());
        let mut out = vec![0u8; size];
        let mut jobs: Vec<Vec<(usize, &mut [u8])>> = (0..lanes).map(|_| vec![]).collect();
        let (mut rest, mut at) = (&mut out[..], 0);
        for k in 0..frame.chunks() {
            let b = frame.band(k);
            let (_, tail) = std::mem::take(&mut rest).split_at_mut(b.start - at);
            let (band, tail) = tail.split_at_mut(b.len());
            jobs[k % lanes].push((k, band));
            rest = tail;
            at = b.end;
        }
        let frame = &frame;
        let done = each(jobs, |lane| {
            let mut d = Decoder::new();
            for (k, band) in lane {
                d.chunk(frame, k, band, &mut Steps::default()).unwrap();
            }
        });
        assert_eq!(done.len(), lanes);
        assert_eq!(out, whole);
        // the clock seam: no panic on the web, and time goes forward
        assert!(clock::Instant::now() >= started);
    }
}
