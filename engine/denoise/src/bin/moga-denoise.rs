//! `moga-denoise <model> <reduce dB> <in.f32> <out.f32> [DeepFilterNet3 folder] [--threads=N]`: a conformed sound
//! (48 kHz stereo 32-bit floats, ops/sound-conform.ts) with its noise taken out, a block at a time
//! ([`moga_denoise::BLOCK`]) on `--threads` threads (1 when not said: the caller decides how many it may take,
//! ops/denoise-job.ts), each below the drawing thread. A block is read and written a second at a time, in place in
//! `<out>.part`, so a thread holds its model and a few seconds of sound whatever the file's length. Where two blocks
//! meet, each keeps its first and its last few milliseconds aside (`<out>.part.seams/<k>`, which also says the block
//! is done); once every block is, the seams are faded and written, and the file moved into place, so a file there is
//! whole. A run that was stopped is picked up from the blocks it finished. Says `{"block":k,"of":n}` as each is done,
//! then `{"seconds":…,"resumed":…}`.
use std::fs::File;
use std::io::{Read, Seek, SeekFrom, Write};
use std::path::{Path, PathBuf};
use std::process::ExitCode;
use std::sync::Mutex;
use std::sync::atomic::{AtomicUsize, Ordering};

use moga_denoise::{
    Block, CHANNELS, Model, RATE, SEAM, Weights, block_frames, block_input, blocks, fade,
    same_channels,
};

fn main() -> ExitCode {
    moga_cpu::lower();
    match run() {
        Ok((seconds, resumed)) => {
            println!("{{\"seconds\":{seconds},\"resumed\":{resumed}}}");
            ExitCode::SUCCESS
        }
        Err(e) => {
            eprintln!("{e}");
            ExitCode::FAILURE
        }
    }
}

/// Bytes a frame takes: two 32-bit floats.
const FRAME: usize = CHANNELS * 4;

fn run() -> Result<(f64, usize), String> {
    let mut threads = 1;
    let mut a = vec![];
    for arg in std::env::args().skip(1) {
        match arg.strip_prefix("--threads=") {
            Some(n) => {
                threads = n
                    .parse()
                    .map_err(|_| format!("--threads takes a number, not {n}"))?
            }
            None => a.push(arg),
        }
    }
    let [model, reduce, input, output, rest @ ..] = a.as_slice() else {
        return Err("usage: moga-denoise <deepFilterNet3|rnnoise> <reduce dB> <in.f32> <out.f32> [model folder] [--threads=N]".into());
    };
    let model = Model::named(model)
        .ok_or_else(|| format!("no model {model}: deepFilterNet3 or rnnoise"))?;
    let reduce: f64 = reduce
        .parse()
        .map_err(|_| format!("reduce is dB, not {reduce}"))?;
    let weights = match (model, rest.first()) {
        (Model::DeepFilterNet3, Some(dir)) => Weights::Folder(Path::new(dir)),
        (Model::DeepFilterNet3, None) => return Err("DeepFilterNet3 needs its folder".into()),
        (Model::RnNoise, _) => Weights::Folder(Path::new("")),
    };
    let total = std::fs::metadata(input)
        .map_err(|e| format!("{input}: {e}"))?
        .len() as usize
        / FRAME;
    let n = blocks(total);
    let part = format!("{output}.part");
    let seams = PathBuf::from(format!("{part}.seams"));
    std::fs::create_dir_all(&seams).map_err(|e| format!("{}: {e}", seams.display()))?;
    let file = std::fs::OpenOptions::new()
        .create(true)
        .write(true)
        .truncate(false)
        .open(&part)
        .map_err(|e| format!("{part}: {e}"))?;
    file.set_len((total * FRAME) as u64)
        .map_err(|e| format!("{part}: {e}"))?;
    let file = Mutex::new(file);
    // the blocks a run before finished: their frames are in place and their seams kept
    let todo: Vec<usize> = (0..n)
        .filter(|k| !seams.join(k.to_string()).exists())
        .collect();
    let resumed = n - todo.len();
    let next = AtomicUsize::new(0);
    let failed = Mutex::new(None);
    std::thread::scope(|s| {
        for _ in 0..threads.clamp(1, todo.len().max(1)) {
            let (todo, next, file, failed, seams) = (&todo, &next, &file, &failed, &seams);
            s.spawn(move || {
                moga_cpu::lower();
                while let Some(&k) = todo.get(next.fetch_add(1, Ordering::Relaxed)) {
                    if failed.lock().unwrap().is_some() {
                        return;
                    }
                    let done = block(model, reduce, weights, k, total, input, file, seams);
                    match done {
                        Ok(()) => println!("{{\"block\":{},\"of\":{n}}}", k + 1),
                        Err(e) => {
                            failed.lock().unwrap().get_or_insert(e);
                            return;
                        }
                    }
                }
            });
        }
    });
    if let Some(e) = failed.into_inner().unwrap() {
        return Err(e);
    }
    // the seams, faded now that both sides of each are done
    let mut file = file.into_inner().unwrap();
    let mut before: Option<Vec<f32>> = None;
    for k in 0..n {
        let (mut head, past) = read_seam(&seams.join(k.to_string()))
            .map_err(|e| format!("{}: {e}", seams.display()))?;
        if let Some(over) = before.take() {
            fade(&over, &mut head);
            file.seek(SeekFrom::Start((k * moga_denoise::BLOCK * FRAME) as u64))
                .and_then(|_| write(&mut file, &head))
                .map_err(|e| format!("{part}: {e}"))?;
        }
        before = Some(past);
    }
    file.sync_all().map_err(|e| format!("{part}: {e}"))?;
    drop(file);
    std::fs::rename(&part, output).map_err(|e| format!("{output}: {e}"))?;
    let _ = std::fs::remove_dir_all(&seams);
    Ok((total as f64 / RATE as f64, resumed))
}

/// Block `k` read, taken out and written in place a second at a time; its seam frames kept aside last.
#[allow(clippy::too_many_arguments)]
fn block(
    model: Model,
    reduce: f64,
    weights: Weights,
    k: usize,
    total: usize,
    input: &str,
    file: &Mutex<File>,
    seams: &Path,
) -> Result<(), String> {
    let (from, to) = block_input(k, total);
    let mut src = File::open(input).map_err(|e| format!("{input}: {e}"))?;
    // both channels the same throughout the block: the model runs once for both
    let mut same = true;
    each_second(&mut src, from, to, |pcm| {
        same &= same_channels(pcm);
        Ok(())
    })
    .map_err(|e| format!("{input}: {e}"))?;
    let mut b = Block::new(model, reduce, weights, k, same)?;
    let own = block_frames(k, total) * CHANNELS;
    let head_len = if k == 0 {
        0
    } else {
        (SEAM * CHANNELS).min(own)
    };
    // where in the block what comes out next goes: its first frames and those past its end are kept aside
    let (mut at, mut head, mut past, mut out) = (0usize, vec![], vec![], vec![]);
    let mut place = |out: &mut Vec<f32>| -> Result<(), String> {
        let mut rest = &out[..];
        let take = rest.len().min(head_len.saturating_sub(at));
        head.extend_from_slice(&rest[..take]);
        (at, rest) = (at + take, &rest[take..]);
        let mine = rest.len().min(own.saturating_sub(at));
        if mine > 0 {
            let mut f = file.lock().unwrap();
            f.seek(SeekFrom::Start(
                ((k * moga_denoise::BLOCK) * FRAME + at * 4) as u64,
            ))
            .and_then(|_| write(&mut *f, &rest[..mine]))
            .map_err(|e| e.to_string())?;
        }
        (at, rest) = (at + mine, &rest[mine..]);
        past.extend_from_slice(rest);
        at += rest.len();
        out.clear();
        Ok(())
    };
    each_second(&mut src, from, to, |pcm| {
        b.push(pcm, &mut out)?;
        place(&mut out)
    })
    .map_err(|e| format!("{input}: {e}"))?;
    b.finish(&mut out)?;
    place(&mut out)?;
    // written whole, then named: a seam file there means the block is done
    let seam = seams.join(k.to_string());
    let tmp = seams.join(format!("{k}.tmp"));
    let mut f = File::create(&tmp).map_err(|e| format!("{}: {e}", tmp.display()))?;
    f.write_all(&(head.len() as u64).to_le_bytes())
        .and_then(|_| write(&mut f, &head))
        .and_then(|_| write(&mut f, &past))
        .and_then(|_| f.sync_all())
        .map_err(|e| format!("{}: {e}", tmp.display()))?;
    file.lock()
        .unwrap()
        .sync_data()
        .map_err(|e| e.to_string())?;
    std::fs::rename(&tmp, &seam).map_err(|e| format!("{}: {e}", seam.display()))
}

/// Frames [from, to) of the conformed sound, a second at a time.
fn each_second(
    src: &mut File,
    from: usize,
    to: usize,
    mut f: impl FnMut(&[f32]) -> Result<(), String>,
) -> Result<(), String> {
    src.seek(SeekFrom::Start((from * FRAME) as u64))
        .map_err(|e| e.to_string())?;
    let (mut bytes, mut pcm) = (vec![0u8; RATE * FRAME], Vec::with_capacity(RATE * CHANNELS));
    let mut left = to - from;
    while left > 0 {
        let n = left.min(RATE);
        src.read_exact(&mut bytes[..n * FRAME])
            .map_err(|e| e.to_string())?;
        pcm.clear();
        pcm.extend(
            bytes[..n * FRAME]
                .as_chunks::<4>()
                .0
                .iter()
                .map(|b| f32::from_le_bytes(*b)),
        );
        f(&pcm)?;
        left -= n;
    }
    Ok(())
}

/// A block's seam: its first frames, then those past its end.
fn read_seam(p: &Path) -> std::io::Result<(Vec<f32>, Vec<f32>)> {
    let bytes = std::fs::read(p)?;
    let (len, rest) = bytes.split_at(8);
    let head = u64::from_le_bytes(len.try_into().unwrap()) as usize;
    let all: Vec<f32> = rest
        .as_chunks::<4>()
        .0
        .iter()
        .map(|b| f32::from_le_bytes(*b))
        .collect();
    let (h, p) = all.split_at(head.min(all.len()));
    Ok((h.to_vec(), p.to_vec()))
}

fn write(w: &mut impl Write, pcm: &[f32]) -> std::io::Result<()> {
    let mut bytes = Vec::with_capacity(pcm.len() * 4);
    for v in pcm {
        bytes.extend_from_slice(&v.to_le_bytes());
    }
    w.write_all(&bytes)
}
