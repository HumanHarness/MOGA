//! How a baked preview frame could be packed (bench/live-or-bake README section F): every combination of row
//! predictor, compressor and number of independent chunks, on frames sampled from a real bake, and the checksums.
//!
//!   codec-climb --dir <bake-inputs run dir> [--every 10] > variants.jsonl
//!
//! The run dir is what bench/live-or-bake/bake-inputs.mjs writes: film.txt ("width height fps frames") and frames.txt
//! (one .rgba.z path per line). Each sampled frame is decoded from today's format into its pixels first; then, per
//! variant and per frame: encode (predict + compress, one thread), bytes, decode on one thread, and decode with one
//! thread per chunk (the time from starting until the whole frame is back, i.e. one frame's latency). Every variant is
//! checked to give back the exact pixels.
//!
//! Predictors (each chunk on its own, its first row stored as it is, so chunks decode independently):
//!   none   the pixels as they are
//!   up     today's MUP1: each pixel minus the one above, as 32-bit words (wrapping)
//!   paeth  PNG's Paeth on each byte: left, above and above-left
//! Compressors: zstd at levels -5…3 (today: 1), and LZ4 (lz4_flex, block format).
//! Checksums over today's payload: SHA-256 (Arm SHA instructions where the CPU has them), BLAKE3, xxh3-64 and xxh3-128.
use std::time::Instant;

fn ms(t: Instant) -> f64 {
    t.elapsed().as_secs_f64() * 1e3
}
fn median(mut v: Vec<f64>) -> f64 {
    v.sort_by(|a, b| a.partial_cmp(b).unwrap());
    v[v.len() / 2]
}
fn p95(mut v: Vec<f64>) -> f64 {
    v.sort_by(|a, b| a.partial_cmp(b).unwrap());
    v[((v.len() as f64 * 0.95) as usize).min(v.len() - 1)]
}

/// Today's format: 32-byte SHA-256, then either "MUP1" + LE width + zstd of row deltas, or zstd of the pixels.
fn decode_today(bytes: &[u8], size: usize) -> Vec<u8> {
    let packed = &bytes[32..];
    let filtered = packed.len() >= 8 && u32::from_be_bytes(packed[0..4].try_into().unwrap()) == 0x4d555031;
    if !filtered {
        return zstd::bulk::decompress(packed, size).unwrap();
    }
    let width = u32::from_le_bytes(packed[4..8].try_into().unwrap()) as usize;
    let mut px = zstd::bulk::decompress(&packed[8..], size).unwrap();
    unpredict(&mut px, width * 4, Pred::Up);
    px
}

#[derive(Clone, Copy, PartialEq, Debug)]
enum Pred {
    None,
    Up,
    Paeth,
}
#[derive(Clone, Copy, PartialEq, Debug)]
enum Codec {
    Zstd(i32),
    Lz4,
}

fn word(b: &[u8], i: usize) -> u32 {
    u32::from_le_bytes([b[i], b[i + 1], b[i + 2], b[i + 3]])
}
fn paeth(a: u8, b: u8, c: u8) -> u8 {
    let p = a as i16 + b as i16 - c as i16;
    let (pa, pb, pc) = ((p - a as i16).abs(), (p - b as i16).abs(), (p - c as i16).abs());
    if pa <= pb && pa <= pc {
        a
    } else if pb <= pc {
        b
    } else {
        c
    }
}

/// Residuals of `px` (rows of `stride` bytes), the first row as it is.
fn predict(px: &[u8], stride: usize, pred: Pred) -> Vec<u8> {
    match pred {
        Pred::None => px.to_vec(),
        Pred::Up => {
            let mut out = px.to_vec();
            for i in (stride..px.len()).step_by(4) {
                let d = word(px, i).wrapping_sub(word(px, i - stride));
                out[i..i + 4].copy_from_slice(&d.to_le_bytes());
            }
            out
        }
        Pred::Paeth => {
            let mut out = vec![0u8; px.len()];
            for i in 0..px.len() {
                let x = i % stride;
                let a = if x >= 4 { px[i - 4] } else { 0 };
                let b = if i >= stride { px[i - stride] } else { 0 };
                let c = if i >= stride && x >= 4 { px[i - stride - 4] } else { 0 };
                out[i] = px[i].wrapping_sub(paeth(a, b, c));
            }
            out
        }
    }
}

/// Undoes `predict` in place.
fn unpredict(buf: &mut [u8], stride: usize, pred: Pred) {
    match pred {
        Pred::None => {}
        Pred::Up => {
            for i in (stride..buf.len()).step_by(4) {
                let v = word(buf, i).wrapping_add(word(buf, i - stride));
                buf[i..i + 4].copy_from_slice(&v.to_le_bytes());
            }
        }
        Pred::Paeth => {
            for i in 0..buf.len() {
                let x = i % stride;
                let a = if x >= 4 { buf[i - 4] } else { 0 };
                let b = if i >= stride { buf[i - stride] } else { 0 };
                let c = if i >= stride && x >= 4 { buf[i - stride - 4] } else { 0 };
                buf[i] = buf[i].wrapping_add(paeth(a, b, c));
            }
        }
    }
}

fn compress(data: &[u8], codec: Codec) -> Vec<u8> {
    match codec {
        Codec::Zstd(l) => zstd::bulk::compress(data, l).unwrap(),
        Codec::Lz4 => lz4_flex::block::compress(data),
    }
}
fn decompress_into(packed: &[u8], codec: Codec, out: &mut [u8]) {
    match codec {
        Codec::Zstd(_) => {
            let n = zstd::bulk::Decompressor::new().unwrap().decompress_to_buffer(packed, out).unwrap();
            assert_eq!(n, out.len());
        }
        Codec::Lz4 => {
            let n = lz4_flex::block::decompress_into(packed, out).unwrap();
            assert_eq!(n, out.len());
        }
    }
}

/// Row ranges of `chunks` chunks of a frame `h` rows high.
fn ranges(h: usize, chunks: usize) -> Vec<(usize, usize)> {
    (0..chunks).map(|k| (h * k / chunks, h * (k + 1) / chunks)).collect()
}

struct Packed {
    parts: Vec<Vec<u8>>,
}

fn encode(px: &[u8], w: usize, h: usize, pred: Pred, codec: Codec, chunks: usize) -> Packed {
    let stride = w * 4;
    let parts = ranges(h, chunks)
        .into_iter()
        .map(|(a, b)| compress(&predict(&px[a * stride..b * stride], stride, pred), codec))
        .collect();
    Packed { parts }
}

/// One thread decodes every chunk in turn.
fn decode_one_thread(p: &Packed, w: usize, h: usize, pred: Pred, codec: Codec, out: &mut [u8]) {
    let stride = w * 4;
    for ((a, b), part) in ranges(h, p.parts.len()).into_iter().zip(&p.parts) {
        let dst = &mut out[a * stride..b * stride];
        decompress_into(part, codec, dst);
        unpredict(dst, stride, pred);
    }
}

/// One thread per chunk, the frame back when all are done.
fn decode_threads(p: &Packed, w: usize, h: usize, pred: Pred, codec: Codec, out: &mut [u8]) {
    let stride = w * 4;
    let rs = ranges(h, p.parts.len());
    let mut rest: &mut [u8] = out;
    let mut slices = vec![];
    for (a, b) in &rs {
        let (head, tail) = rest.split_at_mut((b - a) * stride);
        slices.push(head);
        rest = tail;
    }
    std::thread::scope(|s| {
        for (dst, part) in slices.into_iter().zip(&p.parts) {
            s.spawn(move || {
                decompress_into(part, codec, dst);
                unpredict(dst, stride, pred);
            });
        }
    });
}

fn main() {
    let args: Vec<String> = std::env::args().collect();
    let opt = |k: &str| args.iter().position(|a| a == k).map(|i| args[i + 1].clone());
    let dir = opt("--dir").expect("--dir");
    let every: usize = opt("--every").map(|s| s.parse().unwrap()).unwrap_or(10);
    let film: Vec<usize> = std::fs::read_to_string(format!("{dir}/film.txt"))
        .unwrap()
        .split_whitespace()
        .map(|s| s.parse().unwrap())
        .collect();
    let (w, h) = (film[0], film[1]);
    let size = w * h * 4;
    let files: Vec<String> = std::fs::read_to_string(format!("{dir}/frames.txt"))
        .unwrap()
        .lines()
        .map(String::from)
        .collect();
    let sample: Vec<&String> = files.iter().step_by(every).collect();
    let frames: Vec<(Vec<u8>, Vec<u8>)> = sample
        .iter()
        .map(|f| {
            let bytes = std::fs::read(f).unwrap();
            (decode_today(&bytes, size), bytes)
        })
        .collect();
    let film_name = std::path::Path::new(&dir).file_name().unwrap().to_string_lossy().to_string();
    eprintln!("{film_name}: {} frames of {w}x{h}", frames.len());

    // checksums over today's payload (what the stage server verifies on every read)
    {
        let mut t = [vec![], vec![], vec![], vec![]];
        for (_, bytes) in &frames {
            let p = &bytes[32..];
            let s = Instant::now();
            {
                use sha2::Digest;
                std::hint::black_box(sha2::Sha256::digest(p));
            }
            t[0].push(ms(s));
            let s = Instant::now();
            std::hint::black_box(blake3::hash(p));
            t[1].push(ms(s));
            let s = Instant::now();
            std::hint::black_box(xxhash_rust::xxh3::xxh3_64(p));
            t[2].push(ms(s));
            let s = Instant::now();
            std::hint::black_box(xxhash_rust::xxh3::xxh3_128(p));
            t[3].push(ms(s));
        }
        let mean_bytes = frames.iter().map(|(_, b)| b.len() - 32).sum::<usize>() / frames.len();
        for (name, v) in ["sha256", "blake3", "xxh3-64", "xxh3-128"].iter().zip(t) {
            println!(
                "{}",
                serde_json::json!({ "kind": "checksum", "lang": "rust", "film": film_name, "frame": [w, h], "hash": name,
                    "payloadBytes": mean_bytes, "ms": median(v.clone()), "p95": p95(v) })
            );
        }
    }

    let mut out = vec![0u8; size];
    for pred in [Pred::Up, Pred::Paeth, Pred::None] {
        for codec in (-5..=3).map(Codec::Zstd).chain([Codec::Lz4]) {
            if codec == Codec::Zstd(0) {
                continue; // zstd's 0 means its default, 3
            }
            for chunks in [1usize, 2, 4, 8] {
                let (mut enc, mut bytes, mut one, mut par) = (vec![], vec![], vec![], vec![]);
                for (i, (px, _)) in frames.iter().enumerate() {
                    let s = Instant::now();
                    let p = encode(px, w, h, pred, codec, chunks);
                    enc.push(ms(s));
                    bytes.push(p.parts.iter().map(|x| x.len()).sum::<usize>() as f64);
                    let s = Instant::now();
                    decode_one_thread(&p, w, h, pred, codec, &mut out);
                    one.push(ms(s));
                    if i == 0 {
                        assert!(out == *px, "{pred:?} {codec:?} {chunks} does not give the pixels back");
                    }
                    let s = Instant::now();
                    decode_threads(&p, w, h, pred, codec, &mut out);
                    par.push(ms(s));
                    if i == 0 {
                        assert!(out == *px, "{pred:?} {codec:?} {chunks} (threads) does not give the pixels back");
                    }
                }
                let (codec_name, level) = match codec {
                    Codec::Zstd(l) => ("zstd", l),
                    Codec::Lz4 => ("lz4", 0),
                };
                println!(
                    "{}",
                    serde_json::json!({ "kind": "variant", "lang": "rust", "film": film_name, "frame": [w, h], "frames": frames.len(),
                        "pred": format!("{pred:?}").to_lowercase(), "codec": codec_name, "level": level, "chunks": chunks,
                        "bytes": median(bytes.clone()), "meanBytes": bytes.iter().sum::<f64>() / bytes.len() as f64,
                        "encodeMs": median(enc), "decodeMs": median(one.clone()), "decodeP95": p95(one),
                        "latencyMs": median(par.clone()), "latencyP95": p95(par) })
                );
                eprintln!("{film_name} {pred:?} {codec:?} x{chunks}");
            }
        }
    }
}
