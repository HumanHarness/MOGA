//! CPU-only reproduction of #2338. Run with rustc --edition 2024 --test engine/tests/ffmpeg_mux.rs.
//! The ignored control uses the former open-ended filter and can fail depending on FFmpeg scheduling.
#[path = "../src/encode/ffmpeg/mux.rs"]
mod mux;
#[allow(dead_code)]
#[path = "../format/src/time.rs"]
mod time;

use std::io::Write;
use std::process::{Command, Stdio};
use std::time::Duration;
use time::Rate;

fn run(cmd: &mut Command) -> Vec<u8> {
    let out = cmd.output().unwrap();
    assert!(
        out.status.success(),
        "{}",
        String::from_utf8_lossy(&out.stderr)
    );
    out.stdout
}

fn film(size: &str, fps: f64, frames: usize, tone: Option<&str>, planned: bool) {
    let dir = std::env::temp_dir().join(format!("moga-mux-{}-{planned}", std::process::id()));
    std::fs::create_dir(&dir).unwrap();
    let wav = dir.join("tone.wav");
    let mp4 = dir.join("film.mp4");
    let rate = Rate::from_f64(fps);
    if let Some(source) = tone {
        run(Command::new("ffmpeg")
            .args(["-y", "-v", "error", "-f", "lavfi", "-i", source, "-ac", "2"])
            .arg(&wav));
    }
    let mut args = Vec::new();
    mux::audio(
        &mut args,
        tone.map(|_| wav.as_path()),
        planned.then_some(frames),
        rate,
        192,
        "aac",
    );
    let mut cmd = Command::new("ffmpeg");
    cmd.args([
        "-y",
        "-v",
        "error",
        "-f",
        "rawvideo",
        "-pix_fmt",
        "nv12",
        "-s",
        size,
        "-r",
        &rate.to_string(),
        "-i",
        "-",
    ])
    .args(args)
    .args(["-c:v", "libx264", "-threads", "1", "-preset", "veryfast"]);
    if fps == 30.0 {
        cmd.args(["-tune", "zerolatency"]);
    }
    let mut child = mux::Process(cmd.arg(&mp4).stdin(Stdio::piped()).spawn().unwrap());
    let mut pipe = child.0.stdin.take().unwrap();
    let pixels = size
        .split('x')
        .map(|v| v.parse::<usize>().unwrap())
        .product::<usize>();
    let mut frame = vec![128; pixels * 3 / 2];
    for i in 0..frames {
        frame[..pixels].fill(if i + 1 == frames { 235 } else { 16 });
        pipe.write_all(&frame).unwrap();
    }
    // Give AAC a head start before the raw video EOF.
    std::thread::sleep(Duration::from_millis(150));
    drop(pipe);
    assert!(child.0.wait().unwrap().success());
    let decode = |args: &[&str]| {
        run(Command::new("ffmpeg")
            .args(["-v", "error", "-threads", "1", "-i"])
            .arg(&mp4)
            .args(args)
            .arg("-"))
    };
    let video = decode(&["-an", "-f", "rawvideo", "-pix_fmt", "gray", "-threads", "1"]);
    assert_eq!(video.len(), frames * pixels);
    assert!(video[(frames - 1) * pixels] > 200);
    let packets = run(Command::new("ffprobe")
        .args([
            "-v",
            "error",
            "-select_streams",
            "a",
            "-show_entries",
            "packet=pts_time",
            "-of",
            "csv=p=0",
        ])
        .arg(&mp4));
    let pts: Vec<f64> = std::str::from_utf8(&packets)
        .unwrap()
        .lines()
        .filter_map(|s| s.split(',').next()?.parse().ok())
        .collect();
    if tone.is_none() {
        assert!(pts.is_empty());
    } else {
        let pcm = decode(&["-vn", "-ac", "1", "-ar", "48000", "-f", "f32le"]);
        let x: Vec<_> = pcm
            .chunks_exact(4)
            .map(|b| f32::from_le_bytes(b.try_into().unwrap()))
            .collect();
        let end = rate.seconds(frames as i64);
        let last = *pts.last().unwrap();
        eprintln!(
            "{size} {frames} frames at {rate}, {} AAC packets, last PTS {last}, {} samples",
            pts.len(),
            x.len()
        );
        assert!((x.len() as f64 / 48000.0 - end).abs() < 0.05);
        // The last 1024-sample AAC packet must contain the final sample.
        let samples = (end * 48000.0).round() as usize;
        assert_eq!(
            (last * 48000.0).round() as usize,
            (samples - 1) / 1024 * 1024
        );
        let rms = |start: usize| {
            (x[start..start + 4800].iter().map(|v| v * v).sum::<f32>() / 4800.0).sqrt()
        };
        assert!(rms(4800) > 0.07);
        if tone.is_some_and(|s| s.contains("afade")) {
            assert!((rms(45600) / rms(4800) - 0.5).abs() < 0.1);
            assert!(rms(81600) < 0.001);
        } else {
            assert!(rms(81600) > 0.07);
        }
    }
    std::fs::remove_dir_all(dir).unwrap();
}

const TWO: &str = "sine=r=48000:d=2";

#[test]
fn planned_export() {
    film("160x90", 30.0, 60, Some(TWO), true);
    film(
        "320x180",
        30.0,
        60,
        Some("sine=r=44100:d=1.5,afade=t=out:st=0.5:d=1"),
        true,
    );
    film("160x90", 29.97, 61, Some("sine=r=48000:d=3"), true);
    film("160x90", 30.0, 1, None, true);
}

#[test]
#[ignore = "negative control for #2338"]
fn open_ended_export() {
    film("160x90", 30.0, 60, Some(TWO), false);
}

#[test]
fn cancellation_reaps_the_encoder_with_the_pipe_still_open() {
    let mut child = mux::Process(
        Command::new("ffmpeg")
            .args(["-v", "error", "-i", "-", "-f", "null", "-"])
            .stdin(Stdio::piped())
            .spawn()
            .unwrap(),
    );
    let mut pipe = child.0.stdin.take().unwrap();
    assert!(child.0.try_wait().unwrap().is_none());
    #[cfg(target_os = "linux")]
    let pid = child.0.id();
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
