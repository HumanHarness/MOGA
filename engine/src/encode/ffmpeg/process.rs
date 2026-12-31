use std::io::{BufRead, BufReader};
use std::path::PathBuf;
use std::process::Child;
use std::thread::JoinHandle;

/// Said by a GPU's encoder that ended before it had encoded anything: it could not open.
pub const NOT_OPENED: &str = "the GPU's encoder could not open";

/// An abandoned export must not keep encoding.
pub struct Process {
    pub child: Child,
    /// the file a GPU's encoder writes
    on_gpu: Option<PathBuf>,
    /// reads what it says on stderr, where that is piped: the first line, once it has ended
    said: Option<JoinHandle<Option<String>>>,
}

impl Process {
    pub fn new(mut child: Child, on_gpu: Option<PathBuf>) -> Self {
        // read all along: a full pipe would stop it
        let said = child.stderr.take().map(|err| {
            // sched: exempt it waits on the pipe and holds one line
            std::thread::spawn(move || {
                let mut first = None;
                for line in BufReader::new(err).split(b'\n').map_while(Result::ok) {
                    let line = String::from_utf8_lossy(&line);
                    eprintln!("{line}");
                    if first.is_none() && !line.trim().is_empty() {
                        first = Some(line.trim().to_owned());
                    }
                }
                first
            })
        });
        Self {
            child,
            on_gpu,
            said,
        }
    }

    /// Waits for it to end: an error in its own words where it failed. The first thing it says is the cause ("out of
    /// memory" from a GPU's encoder); what follows is what came of it.
    pub fn end(&mut self) -> Result<(), String> {
        let status = self.child.wait().map_err(|e| format!("ffmpeg: {e}"))?;
        let said = self.said.take().and_then(|t| t.join().ok()).flatten();
        if status.success() {
            return Ok(());
        }
        let why = said.unwrap_or_else(|| format!("ffmpeg exited with {status}"));
        // ffmpeg begins the file once its encoders are open, and has written it all by the time it ends
        let empty = |f: &PathBuf| std::fs::metadata(f).is_ok_and(|m| m.len() == 0);
        Err(if self.on_gpu.as_ref().is_some_and(empty) {
            format!("{NOT_OPENED}: {why}")
        } else {
            format!("ffmpeg could not encode: {why}")
        })
    }
}

impl Drop for Process {
    fn drop(&mut self) {
        if matches!(self.child.try_wait(), Ok(None)) {
            let _ = self.child.kill();
            let _ = self.child.wait();
        }
    }
}
