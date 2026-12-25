use crate::time::Rate;
use std::path::Path;
use std::process::Child;

pub fn audio(
    args: &mut Vec<String>,
    sound: Option<&Path>,
    frames: Option<usize>,
    rate: Rate,
    kbps: u32,
    lib: &str,
) {
    let Some(sound) = sound else { return };
    args.extend(["-i".into(), sound.to_string_lossy().into_owned()]);
    args.extend(["-map", "0:v", "-map", "1:a:0", "-af"].map(String::from));
    if let Some(frames) = frames {
        // AAC can run ahead of the pipe's EOF with -shortest (#2338). Bound the resampled
        // sound alone so the video encoder can flush every frame, including reordered ones.
        let samples =
            (frames as u128 * 48000 * rate.den as u128 + rate.num as u128 / 2) / rate.num as u128;
        args.push(format!(
            "aresample=48000,apad=whole_len={samples},atrim=end_sample={samples}"
        ));
    } else {
        args.extend(["apad", "-shortest"].map(String::from));
    }
    args.extend(["-ar", "48000", "-ac", "2", "-c:a", lib, "-b:a"].map(String::from));
    args.push(format!("{kbps}k"));
}

/// An abandoned export must not keep encoding the rest of a planned soundtrack.
pub struct Process(pub Child);

impl Drop for Process {
    fn drop(&mut self) {
        if matches!(self.0.try_wait(), Ok(None)) {
            let _ = self.0.kill();
            let _ = self.0.wait();
        }
    }
}
