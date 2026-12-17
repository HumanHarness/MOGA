//! The computer's cores as decoders share them: every thread that decodes runs below the priority of the thread that
//! draws, so the drawing never waits on a time slice a decoder holds (#1669, #1780).
//!
//! On BEAR-PC (16 threads) four 4K ProRes HQ clips decoding at the drawing thread's own priority took it off the CPU
//! for a time slice at each of its GPU calls: the player drew 10.7 frames a second, 248 ms at p95; decoding lowered, it
//! drew 22–43 with the drawing thread at a quarter of a core. A decoder at a lower priority still takes every core the
//! drawing leaves.
//!
//! What runs below the drawing: the threads that decode a clip ahead ([`lower`], from `ahead`, which also lowers the
//! threads libav starts for a clip on Linux, which take their creator's priority), the pool that splits a frame over
//! the cores ([`run`], craft's ProRes slices), and an ffmpeg process ([`lowered`]). Media Foundation's own threads are
//! the system's, left as they are.

/// Threads a software decoder splits a frame over: enough to keep up with one clip, leaving the rest to the other
/// clips and the encoder (libav's `thread_count`, the software places' floor).
pub fn threads() -> usize {
    (crate::parallel::available() / 2).clamp(1, 8)
}

/// Runs `decode` on the decoding pool, where the work it splits (`rayon`'s) spreads over one thread fewer than the
/// computer has, every one below the drawing thread.
#[cfg(not(any(target_arch = "wasm32", target_os = "ios", target_os = "android")))]
pub fn run<R: Send>(decode: impl FnOnce() -> R + Send) -> R {
    static POOL: std::sync::OnceLock<rayon::ThreadPool> = std::sync::OnceLock::new();
    POOL.get_or_init(|| {
        rayon::ThreadPoolBuilder::new()
            .num_threads(crate::parallel::available().saturating_sub(1).max(1))
            .thread_name(|i| format!("moga-cpu-decode-{i}"))
            .start_handler(|_| lower())
            .build()
            .expect("the decoding threads start")
    })
    .install(decode)
}

/// Lowers the calling thread's scheduling priority below the drawing thread's, which stays at the default.
pub fn lower() {
    #[cfg(windows)]
    // SAFETY: the pseudo handle of the calling thread, always valid for it.
    unsafe {
        use windows::Win32::System::Threading::{
            GetCurrentThread, SetThreadPriority, THREAD_PRIORITY_BELOW_NORMAL,
        };
        let _ = SetThreadPriority(GetCurrentThread(), THREAD_PRIORITY_BELOW_NORMAL);
    }
    #[cfg(target_os = "linux")]
    // SAFETY: plain system calls on the calling thread's own id; on Linux a thread's nice value is its own.
    unsafe {
        libc::setpriority(libc::PRIO_PROCESS, libc::gettid() as libc::id_t, NICE);
    }
    #[cfg(target_vendor = "apple")]
    // SAFETY: sets the calling thread's own quality of service.
    unsafe {
        libc::pthread_set_qos_class_self_np(libc::qos_class_t::QOS_CLASS_UTILITY, 0);
    }
}

/// How far below the default a decoding thread or process runs on Linux and macOS (`nice`).
#[cfg(unix)]
const NICE: libc::c_int = 10;

/// `command`, to start as a process below the drawing thread: an ffmpeg decoding a clip.
#[cfg(not(any(target_arch = "wasm32", target_os = "ios", target_os = "android")))]
pub fn lowered(command: &mut std::process::Command) -> &mut std::process::Command {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        // BELOW_NORMAL_PRIORITY_CLASS
        command.creation_flags(0x0000_4000);
    }
    #[cfg(unix)]
    {
        use std::os::unix::process::CommandExt;
        // SAFETY: only setpriority, which is async-signal-safe, runs between fork and exec.
        unsafe {
            command.pre_exec(|| {
                libc::setpriority(libc::PRIO_PROCESS, 0, NICE);
                Ok(())
            });
        }
    }
    command
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The pool's threads run below the thread that asks, which stays where it was.
    #[cfg(target_os = "linux")]
    #[test]
    fn the_decoding_pool_runs_below_the_caller() {
        // SAFETY: reads of the calling thread's own nice value.
        let nice =
            || unsafe { libc::getpriority(libc::PRIO_PROCESS, libc::gettid() as libc::id_t) };
        let caller = nice();
        let pooled = run(|| rayon::join(nice, nice));
        assert!(
            pooled.0 > caller && pooled.1 > caller,
            "{caller} {pooled:?}"
        );
        assert_eq!(nice(), caller);
    }

    /// An ffmpeg process started lowered runs below this one.
    #[cfg(target_os = "linux")]
    #[test]
    fn a_lowered_process_runs_below_the_drawing() {
        let out = lowered(
            std::process::Command::new("sh").args(["-c", "cut -d' ' -f19 /proc/self/stat"]),
        )
        .output()
        .unwrap();
        let theirs: i32 = String::from_utf8_lossy(&out.stdout).trim().parse().unwrap();
        // SAFETY: reads this process's own nice value.
        let ours = unsafe { libc::getpriority(libc::PRIO_PROCESS, 0) };
        assert!(theirs > ours, "{theirs} {ours}");
    }
}
