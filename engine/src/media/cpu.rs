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
//! the cores ([`run`], craft's ProRes slices), and an ffmpeg process, decoding or encoding ([`spawn`]). Media
//! Foundation's own threads are the system's, left as they are.
//!
//! Below in priority, never on slower cores (#1822). On a computer with performance and efficiency cores the system
//! puts work it judges to be in the background on the efficiency cores: Windows 11 throttles (EcoQoS) a process with
//! no window in front, macOS runs utility quality of service there. On BEAR-PC (i5-12600KF, 6 performance and 4
//! efficiency cores) a 4K ProRes HQ frame split over the pool decoded 15.9 times a second throttled and 74.5 not, the
//! same whether the pool had 4 threads or 16: throttled, all of it ran on the 4 efficiency cores. A decoder is what
//! the player waits on, in front or behind (an export), so each one opts out of the throttling while it keeps its
//! lower priority: Windows' execution speed throttling off for the thread or process, user-initiated quality of
//! service on Apple, under the drawing thread's user-interactive.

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

/// Lowers the calling thread's scheduling priority below the drawing thread's, which stays at the default, and keeps
/// it off the efficiency cores the system sends background work to.
pub fn lower() {
    #[cfg(windows)]
    // SAFETY: the pseudo handle of the calling thread, always valid for it; the state is a live local of the size passed.
    unsafe {
        use windows::Win32::System::Threading::{
            GetCurrentThread, SetThreadInformation, SetThreadPriority,
            THREAD_POWER_THROTTLING_CURRENT_VERSION, THREAD_POWER_THROTTLING_EXECUTION_SPEED,
            THREAD_POWER_THROTTLING_STATE, THREAD_PRIORITY_BELOW_NORMAL, ThreadPowerThrottling,
        };
        let thread = GetCurrentThread();
        let _ = SetThreadPriority(thread, THREAD_PRIORITY_BELOW_NORMAL);
        // the bit in the control mask and not in the state: the system never throttles this thread's speed
        let state = THREAD_POWER_THROTTLING_STATE {
            Version: THREAD_POWER_THROTTLING_CURRENT_VERSION,
            ControlMask: THREAD_POWER_THROTTLING_EXECUTION_SPEED,
            StateMask: 0,
        };
        let _ = SetThreadInformation(
            thread,
            ThreadPowerThrottling,
            (&raw const state).cast(),
            size_of::<THREAD_POWER_THROTTLING_STATE>() as u32,
        );
    }
    #[cfg(target_os = "linux")]
    // SAFETY: plain system calls on the calling thread's own id; on Linux a thread's nice value is its own.
    unsafe {
        libc::setpriority(libc::PRIO_PROCESS, libc::gettid() as libc::id_t, NICE);
    }
    #[cfg(target_vendor = "apple")]
    // SAFETY: sets the calling thread's own quality of service.
    unsafe {
        libc::pthread_set_qos_class_self_np(libc::qos_class_t::QOS_CLASS_USER_INITIATED, 0);
    }
}

/// How far below the default a decoding thread or process runs on Linux and macOS (`nice`).
#[cfg(unix)]
const NICE: libc::c_int = 10;

/// Starts `command` as a process below the drawing thread and, on Windows, never throttled to the efficiency cores: an
/// ffmpeg decoding a clip, or encoding an export (`crate::encode::ffmpeg`).
#[cfg(not(any(target_arch = "wasm32", target_os = "ios", target_os = "android")))]
pub fn spawn(command: &mut std::process::Command) -> std::io::Result<std::process::Child> {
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
    let child = command.spawn()?;
    #[cfg(windows)]
    // SAFETY: the child's handle, open while `child` lives; the state is a live local of the size passed.
    unsafe {
        use std::os::windows::io::AsRawHandle;
        use windows::Win32::Foundation::HANDLE;
        use windows::Win32::System::Threading::{
            PROCESS_POWER_THROTTLING_CURRENT_VERSION, PROCESS_POWER_THROTTLING_EXECUTION_SPEED,
            PROCESS_POWER_THROTTLING_STATE, ProcessPowerThrottling, SetProcessInformation,
        };
        // its threads are libav's, out of reach of `lower`: the process as a whole opts out
        let state = PROCESS_POWER_THROTTLING_STATE {
            Version: PROCESS_POWER_THROTTLING_CURRENT_VERSION,
            ControlMask: PROCESS_POWER_THROTTLING_EXECUTION_SPEED,
            StateMask: 0,
        };
        let _ = SetProcessInformation(
            HANDLE(child.as_raw_handle()),
            ProcessPowerThrottling,
            (&raw const state).cast(),
            size_of::<PROCESS_POWER_THROTTLING_STATE>() as u32,
        );
    }
    Ok(child)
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

    /// The pool's threads run below the caller and the system may not throttle them to its efficiency cores.
    #[cfg(windows)]
    #[test]
    fn the_decoding_pool_is_never_throttled() {
        use windows::Win32::System::Threading::{
            GetCurrentThread, GetThreadInformation, GetThreadPriority,
            THREAD_POWER_THROTTLING_CURRENT_VERSION, THREAD_POWER_THROTTLING_EXECUTION_SPEED,
            THREAD_POWER_THROTTLING_STATE, ThreadPowerThrottling,
        };
        let read = || {
            let mut state = THREAD_POWER_THROTTLING_STATE {
                Version: THREAD_POWER_THROTTLING_CURRENT_VERSION,
                ..Default::default()
            };
            // SAFETY: the calling thread's pseudo handle; the state is a live local of the size passed.
            unsafe {
                GetThreadInformation(
                    GetCurrentThread(),
                    ThreadPowerThrottling,
                    (&raw mut state).cast(),
                    size_of::<THREAD_POWER_THROTTLING_STATE>() as u32,
                )
                .unwrap();
                (GetThreadPriority(GetCurrentThread()), state)
            }
        };
        let caller = read();
        let (priority, state) = run(read);
        assert!(priority < caller.0, "{priority} {}", caller.0);
        assert_eq!(
            state.ControlMask & THREAD_POWER_THROTTLING_EXECUTION_SPEED,
            THREAD_POWER_THROTTLING_EXECUTION_SPEED
        );
        assert_eq!(state.StateMask & THREAD_POWER_THROTTLING_EXECUTION_SPEED, 0);
    }

    /// An ffmpeg process started lowered runs below this one.
    #[cfg(target_os = "linux")]
    #[test]
    fn a_lowered_process_runs_below_the_drawing() {
        let out = spawn(
            std::process::Command::new("sh")
                .args(["-c", "cut -d' ' -f19 /proc/self/stat"])
                .stdout(std::process::Stdio::piped()),
        )
        .unwrap()
        .wait_with_output()
        .unwrap();
        let theirs: i32 = String::from_utf8_lossy(&out.stdout).trim().parse().unwrap();
        // SAFETY: reads this process's own nice value.
        let ours = unsafe { libc::getpriority(libc::PRIO_PROCESS, 0) };
        assert!(theirs > ours, "{theirs} {ours}");
    }
}
