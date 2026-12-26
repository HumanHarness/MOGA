//! Starting MOGA outside the app (`features/engine.ts`). What the app starts through NSH's `process` module ends with
//! it: on Windows each such program is in a job that takes everything it started down too, and no program in it can
//! leave. The shared `moga serve` goes on without the app that started it, so its starter is run here instead, as a
//! plain child, and what that leaves running is nobody's.

use std::{
    io::ErrorKind,
    path::{Path, PathBuf},
    process::{Command, Stdio},
};

use moga_gpu::memory::device::moga_home;
use nsh_core::prelude::*;

/// Programs started to outlive the app.
#[module]
pub struct Outside;

#[module]
impl Outside {
    /// Runs `program` with `args` to its end and gives what it printed; what it started goes on. Rejects with what it
    /// said when it fails.
    pub async fn run(program: String, args: Vec<String>) -> Result<String, JsError> {
        blocking(move || ran(&program, &args))
            .await
            .unwrap_or_else(|e| Err(e.to_string()))
            .map_err(JsError::Error)
    }

    /// Starts `program` with `args` in the MOGA home, made if it is missing, and gives its pid without waiting. It goes
    /// on when the app ends and holds nothing of the app's. Windows only: elsewhere a program is started through the
    /// person's shell (`run`).
    pub async fn start(program: String, args: Vec<String>) -> Result<u32, JsError> {
        blocking(move || alone::start(&program, &args, &home()?))
            .await
            .unwrap_or_else(|e| Err(e.to_string()))
            .map_err(JsError::Error)
    }

    /// What the `moga serve` of the MOGA home wrote about itself (`ops/shared-serve.ts`), or null where there is none.
    pub async fn written() -> Result<Option<String>, JsError> {
        blocking(|| written(&home()?))
            .await
            .unwrap_or_else(|e| Err(e.to_string()))
            .map_err(JsError::Error)
    }

    /// Whether the program with this pid still runs.
    pub fn lives(pid: u32) -> bool {
        alone::lives(pid)
    }
}

fn home() -> Result<PathBuf, String> {
    moga_home().ok_or_else(|| "this computer names no home folder".to_owned())
}

fn written(home: &Path) -> Result<Option<String>, String> {
    let file = home.join("serve").join("serve.json");
    match std::fs::read_to_string(&file) {
        Ok(said) => Ok(Some(said)),
        Err(e) if e.kind() == ErrorKind::NotFound => Ok(None),
        Err(e) => Err(format!("{}: {e}", file.display())),
    }
}

#[cfg(target_os = "windows")]
mod alone {
    use std::{ffi::OsStr, os::windows::ffi::OsStrExt, path::Path, ptr::null};

    use windows_sys::Win32::{
        Foundation::{CloseHandle, ERROR_ACCESS_DENIED, GetLastError, WAIT_TIMEOUT},
        System::Threading::{
            CREATE_NO_WINDOW, CreateProcessW, OpenProcess, PROCESS_INFORMATION,
            PROCESS_SYNCHRONIZE, STARTUPINFOW, WaitForSingleObject,
        },
    };

    fn wide(s: impl AsRef<OsStr>) -> Vec<u16> {
        s.as_ref().encode_wide().chain([0]).collect()
    }

    /// `std`'s `Command` lets a program inherit every handle of the app's that can be, its output among them, and
    /// whoever reads the app's output would wait for the serve to end. So the system is asked itself, for none.
    pub fn start(program: &str, args: &[String], dir: &Path) -> Result<u32, String> {
        std::fs::create_dir_all(dir).map_err(|e| format!("{}: {e}", dir.display()))?;
        // paths, words and options: none holds a quote or ends in a backslash
        let line: Vec<String> = std::iter::once(program)
            .chain(args.iter().map(String::as_str))
            .map(|a| format!("\"{a}\""))
            .collect();
        let (file, mut line, dir) = (wide(program), wide(line.join(" ")), wide(dir));
        let startup = STARTUPINFOW {
            cb: size_of::<STARTUPINFOW>() as u32,
            ..Default::default()
        };
        let mut started = PROCESS_INFORMATION::default();
        // SAFETY: every string ends in a zero and, like both structures, outlives the call
        let ok = unsafe {
            CreateProcessW(
                file.as_ptr(),
                line.as_mut_ptr(),
                null(),
                null(),
                0,
                // a console of its own without a window, which the programs it starts share: with none at all, each
                // of them (ffmpeg, git) would open one
                CREATE_NO_WINDOW,
                null(),
                dir.as_ptr(),
                &startup,
                &mut started,
            )
        };
        if ok == 0 {
            return Err(format!("{program}: {}", std::io::Error::last_os_error()));
        }
        // SAFETY: the call above opened both, and nothing else has them
        unsafe {
            CloseHandle(started.hThread);
            CloseHandle(started.hProcess);
        }
        Ok(started.dwProcessId)
    }

    pub fn lives(pid: u32) -> bool {
        // SAFETY: the handle is this function's own, and closed once
        unsafe {
            let process = OpenProcess(PROCESS_SYNCHRONIZE, 0, pid);
            if process.is_null() {
                // one started with more rights than the app's lives, and may not be opened
                return GetLastError() == ERROR_ACCESS_DENIED;
            }
            let runs = WaitForSingleObject(process, 0) == WAIT_TIMEOUT;
            CloseHandle(process);
            runs
        }
    }
}

#[cfg(not(target_os = "windows"))]
mod alone {
    use std::path::Path;

    pub fn start(program: &str, _args: &[String], _dir: &Path) -> Result<u32, String> {
        Err(format!("{program}: started this way on Windows only"))
    }

    pub fn lives(_pid: u32) -> bool {
        false
    }
}

fn ran(program: &str, args: &[String]) -> Result<String, String> {
    let mut command = Command::new(program);
    command.args(args).stdin(Stdio::null());
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        // a console program gets no window of its own
        command.creation_flags(windows_sys::Win32::System::Threading::CREATE_NO_WINDOW);
    }
    let out = command.output().map_err(|e| format!("{program}: {e}"))?;
    let said = |bytes: &[u8]| String::from_utf8_lossy(bytes).trim().to_owned();
    if out.status.success() {
        return Ok(said(&out.stdout));
    }
    let wrong = said(&out.stderr);
    Err(if wrong.is_empty() {
        out.status.to_string()
    } else {
        wrong
    })
}
