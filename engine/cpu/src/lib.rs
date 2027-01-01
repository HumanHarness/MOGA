//! Work below the drawing thread, never on slower cores (docs in engine/src/media/cpu.rs, #1669, #1780, #1822): the
//! calling thread lowered ([`lower`]), or a process started lowered ([`spawn`]). A crate of its own so the programs
//! beside the engine (moga-denoise) run their work under the same rule without carrying the engine.

#[cfg(any(windows, test))]
mod cores;

/// Lowers the calling thread's scheduling priority below the drawing thread's, which stays at the default, and keeps
/// it off the efficiency cores the system sends background work to.
pub fn lower() {
    #[cfg(windows)]
    // SAFETY: the pseudo handle of the calling thread, always valid for it; the state is a live local of the size passed.
    unsafe {
        use windows::Win32::System::Threading::{
            GetCurrentThread, SetThreadInformation, SetThreadPriority, SetThreadSelectedCpuSets,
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
        let fast = cores::fast();
        if !fast.is_empty() {
            let _ = SetThreadSelectedCpuSets(thread, fast);
        }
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

/// Runs `work` with the calling thread back at the drawing thread's priority, then as it was (#2606): for work the
/// drawing waits on, and for a call that binds the thread to one core, as Windows' H.264 decoder does. Only on Windows,
/// where a lowered thread may never get a core that other programs keep busy; elsewhere it gets its lower share.
pub fn raised<R>(work: impl FnOnce() -> R) -> R {
    #[cfg(windows)]
    let _back = {
        use windows::Win32::System::Threading::{
            GetCurrentThread, GetThreadPriority, SetThreadPriority, THREAD_PRIORITY,
            THREAD_PRIORITY_NORMAL,
        };
        struct Back(THREAD_PRIORITY);
        impl Drop for Back {
            fn drop(&mut self) {
                // SAFETY: the pseudo handle of the calling thread; the guard never leaves the thread it was made on.
                unsafe {
                    let _ = SetThreadPriority(GetCurrentThread(), self.0);
                }
            }
        }
        // SAFETY: the pseudo handle of the calling thread, always valid for it.
        unsafe {
            let thread = GetCurrentThread();
            let was = Back(THREAD_PRIORITY(GetThreadPriority(thread)));
            let _ = SetThreadPriority(thread, THREAD_PRIORITY_NORMAL);
            was
        }
    };
    work()
}

/// Keeps Windows from throttling this process: the Studio (#2770) and moga-gpu, as they start. Windows 11 takes a
/// process whose window other windows cover for background work and queues all its threads, at whatever priority, on
/// the efficiency cores. With other programs keeping those full, the threads had work and no core for up to half a
/// minute at a time beside idle performance cores, and a project opened under another window took a minute instead of
/// ten seconds. A person who opens a project, plays one or exports it and looks at something else meanwhile still waits
/// for it. A thread with nothing to do costs no power either way. Nothing to do on another system.
pub fn never_throttled() {
    #[cfg(windows)]
    // SAFETY: the pseudo handle of this process, always valid.
    unsafe {
        unthrottle(windows::Win32::System::Threading::GetCurrentProcess());
    }
}

/// Keeps this process, with every thread it starts, on the performance cores and out of throttling: the processes of the
/// browser that draws pages, and the page server they belong to (#3256). Chromium lowers its own processes as it sees
/// fit, and Windows queues lowered work on the efficiency cores whether it is throttled or not ([`cores`]), so with those
/// kept full by other programs a page took several seconds to open. Nothing to do on another system, or where the cores
/// are alike.
pub fn on_fast_cores() {
    never_throttled();
    #[cfg(windows)]
    {
        use windows::Win32::System::Threading::{GetCurrentProcess, SetProcessDefaultCpuSets};
        let fast = cores::fast();
        if !fast.is_empty() {
            // SAFETY: the pseudo handle of this process, always valid; the ids live as long as the process.
            let _ = unsafe { SetProcessDefaultCpuSets(GetCurrentProcess(), Some(fast)) };
        }
    }
}

/// Takes a process off the system's execution speed throttling. One that Windows refuses runs on as it did.
///
/// # Safety
/// `process` is an open handle that may set the process's information.
#[cfg(windows)]
unsafe fn unthrottle(process: windows::Win32::Foundation::HANDLE) {
    use windows::Win32::System::Threading::{
        PROCESS_POWER_THROTTLING_CURRENT_VERSION, PROCESS_POWER_THROTTLING_EXECUTION_SPEED,
        PROCESS_POWER_THROTTLING_STATE, ProcessPowerThrottling, SetProcessInformation,
    };
    // the bit in the control mask and not in the state: the system never throttles the process's speed
    let state = PROCESS_POWER_THROTTLING_STATE {
        Version: PROCESS_POWER_THROTTLING_CURRENT_VERSION,
        ControlMask: PROCESS_POWER_THROTTLING_EXECUTION_SPEED,
        StateMask: 0,
    };
    // SAFETY: the caller's handle; the state is a live local of the size passed.
    let _ = unsafe {
        SetProcessInformation(
            process,
            ProcessPowerThrottling,
            (&raw const state).cast(),
            size_of::<PROCESS_POWER_THROTTLING_STATE>() as u32,
        )
    };
}

/// How far below the default a decoding thread or process runs on Linux and macOS (`nice`).
#[cfg(unix)]
const NICE: libc::c_int = 10;

/// Starts `command` as a process below the drawing thread and, on Windows, never throttled to the efficiency cores: an
/// ffmpeg decoding a clip, or encoding an export (moga-gpu's `encode::ffmpeg`).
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
    // SAFETY: the child's handle, open while `child` lives.
    unsafe {
        use std::os::windows::io::AsRawHandle;
        use windows::Win32::Foundation::HANDLE;
        use windows::Win32::System::Threading::SetProcessDefaultCpuSets;
        // its threads are libav's, out of reach of `lower`: the process as a whole opts out
        unthrottle(HANDLE(child.as_raw_handle()));
        let fast = cores::fast();
        if !fast.is_empty() {
            let _ = SetProcessDefaultCpuSets(HANDLE(child.as_raw_handle()), Some(fast));
        }
    }
    Ok(child)
}

#[cfg(all(test, windows))]
mod tests {
    /// A process kept to the performance cores says so for every thread it starts.
    #[test]
    fn this_process_is_kept_to_the_fast_cores() {
        use windows::Win32::System::Threading::{
            GetCurrentProcess, GetProcessDefaultCpuSets, SetProcessDefaultCpuSets,
        };
        super::on_fast_cores();
        let (mut ids, mut n) = ([0; 1024], 0);
        // SAFETY: this process's pseudo handle, and live locals; the other tests run on any core again after.
        let read = unsafe {
            let read = GetProcessDefaultCpuSets(GetCurrentProcess(), Some(&mut ids), &mut n);
            let _ = SetProcessDefaultCpuSets(GetCurrentProcess(), None);
            read
        };
        assert!(read.as_bool());
        let mut ids = ids[..n as usize].to_vec();
        ids.sort();
        let mut fast = super::cores::fast().to_vec();
        fast.sort();
        assert_eq!(ids, fast);
    }

    /// The process says for itself that it is not throttled, and leaves nothing for Windows to judge.
    #[test]
    fn this_process_is_never_throttled() {
        use windows::Win32::System::Threading::{
            GetCurrentProcess, GetProcessInformation, PROCESS_POWER_THROTTLING_CURRENT_VERSION,
            PROCESS_POWER_THROTTLING_EXECUTION_SPEED, PROCESS_POWER_THROTTLING_STATE,
            ProcessPowerThrottling,
        };
        super::never_throttled();
        let mut state = PROCESS_POWER_THROTTLING_STATE {
            Version: PROCESS_POWER_THROTTLING_CURRENT_VERSION,
            ..Default::default()
        };
        // SAFETY: this process's pseudo handle; the state is a live local of the size passed.
        unsafe {
            GetProcessInformation(
                GetCurrentProcess(),
                ProcessPowerThrottling,
                (&raw mut state).cast(),
                size_of::<PROCESS_POWER_THROTTLING_STATE>() as u32,
            )
        }
        .unwrap();
        assert_ne!(
            state.ControlMask & PROCESS_POWER_THROTTLING_EXECUTION_SPEED,
            0
        );
        assert_eq!(
            state.StateMask & PROCESS_POWER_THROTTLING_EXECUTION_SPEED,
            0
        );
    }
}
