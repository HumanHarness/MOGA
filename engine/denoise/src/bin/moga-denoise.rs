//! `moga-denoise <model> <reduce dB> <in.f32> <out.f32> [DeepFilterNet3 folder]`: a conformed sound (48 kHz stereo
//! 32-bit floats, ops/sound-conform.ts) with its noise taken out, written aside and moved into place so a file there is
//! whole. Says `{"seconds":…}` on stdout.
use std::path::Path;
use std::process::ExitCode;

use std::io::{Read, Write};

use moga_denoise::{CHANNELS, Denoiser, Model, RATE, Weights};

fn main() -> ExitCode {
    match run() {
        Ok(seconds) => {
            println!("{{\"seconds\":{seconds}}}");
            ExitCode::SUCCESS
        }
        Err(e) => {
            eprintln!("{e}");
            ExitCode::FAILURE
        }
    }
}

fn run() -> Result<f64, String> {
    let a: Vec<String> = std::env::args().skip(1).collect();
    let [model, reduce, input, output, rest @ ..] = a.as_slice() else {
        return Err("usage: moga-denoise <deepFilterNet3|rnnoise> <reduce dB> <in.f32> <out.f32> [model folder]".into());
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
    // a second at a time: an hour of sound is 1.4 GB of floats, never held whole
    let mut from =
        std::io::BufReader::new(std::fs::File::open(input).map_err(|e| format!("{input}: {e}"))?);
    let part = format!("{output}.{}.part", std::process::id());
    let mut to =
        std::io::BufWriter::new(std::fs::File::create(&part).map_err(|e| format!("{part}: {e}"))?);
    let mut d = Denoiser::new(model, reduce, weights)?;
    let (mut bytes, mut pcm, mut out) = (vec![0u8; RATE * CHANNELS * 4], vec![], vec![]);
    let mut frames = 0;
    loop {
        let n = read_full(&mut from, &mut bytes).map_err(|e| format!("{input}: {e}"))?;
        if n == 0 {
            break;
        }
        pcm.clear();
        pcm.extend(
            bytes[..n]
                .as_chunks::<4>()
                .0
                .iter()
                .map(|b| f32::from_le_bytes(*b)),
        );
        frames += pcm.len() / CHANNELS;
        out.clear();
        d.push(&pcm, &mut out)?;
        write(&mut to, &out).map_err(|e| format!("{part}: {e}"))?;
    }
    out.clear();
    d.finish(&mut out)?;
    write(&mut to, &out).map_err(|e| format!("{part}: {e}"))?;
    to.flush().map_err(|e| format!("{part}: {e}"))?;
    drop(to);
    std::fs::rename(&part, output).map_err(|e| format!("{output}: {e}"))?;
    Ok(frames as f64 / RATE as f64)
}

/// Fills `buf` as far as the file goes: how many bytes it read (0 at its end).
fn read_full(r: &mut impl Read, buf: &mut [u8]) -> std::io::Result<usize> {
    let mut n = 0;
    while n < buf.len() {
        match r.read(&mut buf[n..])? {
            0 => break,
            k => n += k,
        }
    }
    Ok(n)
}

fn write(w: &mut impl Write, pcm: &[f32]) -> std::io::Result<()> {
    for v in pcm {
        w.write_all(&v.to_le_bytes())?;
    }
    Ok(())
}
