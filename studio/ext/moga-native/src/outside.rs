//! Starting MOGA outside the app (`features/engine.ts`). What the app starts through NSH's `process` module ends with
//! it: on Windows each such program is in a job that takes everything it started down too, and no program in it can
//! leave. The shared `moga serve` goes on without the app that started it, so its starter is run here instead, as a
//! plain child, and what that leaves running is nobody's.

use std::process::{Command, Stdio};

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
