//! An export dropped before its end leaves no encoder running. CPU only: rustc --edition 2024 --test
//! engine/tests/ffmpeg_process.rs.
#[path = "../src/encode/ffmpeg/process.rs"]
#[allow(dead_code)]
// what an export asks of one that ended, tested where it is written (encode/ffmpeg.rs)
mod process;

use std::io::Write;
use std::process::{Command, Stdio};

#[test]
fn cancellation_reaps_the_encoder_with_the_pipe_still_open() {
    let mut child = process::Process::new(
        Command::new("ffmpeg")
            .args(["-v", "error", "-i", "-", "-f", "null", "-"])
            .stdin(Stdio::piped())
            .spawn()
            .unwrap(),
        None,
    );
    let mut pipe = child.child.stdin.take().unwrap();
    assert!(child.child.try_wait().unwrap().is_none());
    #[cfg(target_os = "linux")]
    let pid = child.child.id();
    drop(child);
    #[cfg(target_os = "linux")]
    {
        linux::assert_reaped(pid);
        // A concurrent fork can still hold the read end until exec.
        assert!(linux::reader_closed(&pipe, 3000));
    }
    let error = pipe.write_all(&[0; 4096]).unwrap_err();
    #[cfg(target_os = "linux")]
    assert_eq!(error.kind(), std::io::ErrorKind::BrokenPipe);
    #[cfg(not(target_os = "linux"))]
    let _ = error;
}

// Keep this test runnable with rustc alone, without Cargo dependencies.
#[cfg(target_os = "linux")]
mod linux {
    use std::ffi::{c_int, c_short, c_ulong};
    use std::os::fd::AsRawFd;

    #[repr(C)]
    struct PollFd {
        fd: c_int,
        events: c_short,
        revents: c_short,
    }
    unsafe extern "C" {
        fn waitpid(pid: c_int, status: *mut c_int, options: c_int) -> c_int;
        fn poll(fds: *mut PollFd, count: c_ulong, timeout: c_int) -> c_int;
    }

    pub fn assert_reaped(pid: u32) {
        const WNOHANG: c_int = 1;
        const ECHILD: i32 = 10;
        // SAFETY: a positive child pid and a null status pointer are valid for waitpid.
        let result = unsafe { waitpid(pid as c_int, std::ptr::null_mut(), WNOHANG) };
        let error = std::io::Error::last_os_error();
        assert_eq!(result, -1, "encoder still running or reaped by the test");
        assert_eq!(error.raw_os_error(), Some(ECHILD));
    }

    pub fn reader_closed(writer: &impl AsRawFd, timeout_ms: c_int) -> bool {
        const POLLERR: c_short = 8;
        let mut fd = PollFd {
            fd: writer.as_raw_fd(),
            events: 0,
            revents: 0,
        };
        // SAFETY: fd is one initialized pollfd and the writer stays open throughout poll.
        let ready = unsafe { poll(&mut fd, 1, timeout_ms) };
        assert!(ready >= 0, "poll: {}", std::io::Error::last_os_error());
        fd.revents & POLLERR != 0
    }

    #[test]
    fn an_inherited_reader_delays_pipe_closure() {
        let (reader, writer) = std::io::pipe().unwrap();
        let inherited = reader.try_clone().unwrap();
        drop(reader);
        assert!(!reader_closed(&writer, 10));
        drop(inherited);
        assert!(reader_closed(&writer, 1000));
    }
}
