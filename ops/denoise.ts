// A sound's noise taken out once for its whole file (docs/decisions/media.md#denoise): a `<Denoise>` first inside an
// <Audio> or a <Video> is not run as the mix plays, as the other effects are, but worked out on the conformed sound by
// moga-denoise (engine/denoise) and kept beside it (out/footage/<file>.pcm/denoise-<model>-<reduce>.f32, in the
// footage cache's budget), so the preview, every render and the loudness meter read the same denoised samples and pay
// for the model once. DeepFilterNet3's files are fetched the first time it is used, pinned by size and sha256, into the
// MOGA home (<home>/denoise/), as the speech model's are (ops/speech/files.ts); RNNoise is built into the program.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { gunzipSync } from 'node:zlib';
import type { SoundEffect } from '../core/sound-effect.ts';
import { download, type Download } from './download.ts';
import { addedToClip } from './footage-cache.ts';
import { home } from './projects.ts';
import { conformSound, type Conformed } from './sound-conform.ts';

const ENGINE = path.resolve(import.meta.dirname, '../engine');
/** The program that takes the noise out, built with the engine (`cargo build --release -p moga-denoise` in engine/). */
export const denoiseBinary = () =>
  process.env.MOGA_DENOISE ?? path.join(ENGINE, 'target/release', process.platform === 'win32' ? 'moga-denoise.exe' : 'moga-denoise');

/** DeepFilterNet3 as upstream publishes it (Rikorose/DeepFilterNet, MIT or Apache-2.0, code and weights): its ONNX
 * export, at the commit deep-filter-rt vendors. */
export const DENOISE_MODEL = {
  name: 'DeepFilterNet3_onnx.tar.gz',
  url: 'https://raw.githubusercontent.com/Rikorose/DeepFilterNet/d375b2d8309e0935d165700c91da9de862a99c31/models/DeepFilterNet3_onnx.tar.gz',
  size: 7_983_136,
  sha256: 'c94d91f70911001c946e0fabb4aa9adc37045f45a03b56008cb0c8244cb63616',
  files: ['config.ini', 'enc.onnx', 'erb_dec.onnx', 'df_dec.onnx'],
};

export type Denoise = { model: 'deepFilterNet3' | 'rnnoise'; reduce: number };

/** What a sound's first effect asks to be taken out before the rest run, if it is a `<Denoise>`. */
export function denoiseOf(effects: readonly SoundEffect[] | undefined): Denoise | null {
  const e = effects?.[0];
  if (e?.kind !== 'denoise') return null;
  const reduce = e.values.reduce;
  return { model: e.choice === 'rnnoise' ? 'rnnoise' : 'deepFilterNet3', reduce: typeof reduce === 'number' ? reduce : 100 };
}

/** As a query names it (`/sound?src=…&denoise=<model>:<reduce>`), or null when it names none or one not known. */
export function denoiseParam(v: string | null): Denoise | null {
  const m = v && /^(deepFilterNet3|rnnoise):(\d+(?:\.\d+)?)$/.exec(v);
  return m ? { model: m[1] as Denoise['model'], reduce: Math.min(100, Number(m[2])) } : null;
}

export const denoiseDir = () => path.join(home(), 'denoise', 'deepfilternet3');

/** DeepFilterNet3's folder, its files fetched and unpacked the first time. */
export async function denoiseModel(o: { signal?: AbortSignal; onProgress?: (d: Download) => void } = {}): Promise<string> {
  const dir = denoiseDir();
  if (DENOISE_MODEL.files.every((f) => fs.existsSync(path.join(dir, f)))) return dir;
  const parent = path.dirname(dir);
  fs.mkdirSync(parent, { recursive: true });
  const tgz = path.join(parent, DENOISE_MODEL.name);
  if (!(fs.existsSync(tgz) && fs.statSync(tgz).size === DENOISE_MODEL.size))
    await download(DENOISE_MODEL.url, { label: 'DeepFilterNet3', size: DENOISE_MODEL.size, sha256: DENOISE_MODEL.sha256, to: tgz, key: 'denoise-dfn3', ...o });
  // unpacked aside and moved in, so a folder there is whole
  const part = `${dir}.${process.pid}.part`;
  fs.rmSync(part, { recursive: true, force: true });
  fs.mkdirSync(part, { recursive: true });
  for (const [name, bytes] of untar(gunzipSync(fs.readFileSync(tgz))))
    if (DENOISE_MODEL.files.includes(path.basename(name))) fs.writeFileSync(path.join(part, path.basename(name)), bytes);
  const missing = DENOISE_MODEL.files.filter((f) => !fs.existsSync(path.join(part, f)));
  if (missing.length) throw new Error(`${DENOISE_MODEL.name} has no ${missing.join(', ')}`);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.renameSync(part, dir);
  return dir;
}

/** The files of a tar archive (ustar: a 512-byte header, then the bytes padded to 512), by name. */
export function untar(tar: Buffer): [string, Buffer][] {
  const out: [string, Buffer][] = [];
  for (let at = 0; at + 512 <= tar.length;) {
    const head = tar.subarray(at, at + 512);
    const name = head.subarray(0, 100).toString('utf8').replace(/\0.*$/s, '');
    if (!name) break;
    const size = parseInt(head.subarray(124, 136).toString('utf8').replace(/\0.*$/s, '').trim() || '0', 8);
    const type = String.fromCharCode(head[156]!);
    if (type === '0' || type === '\0') out.push([name, tar.subarray(at + 512, at + 512 + size)]);
    at += 512 + Math.ceil(size / 512) * 512;
  }
  return out;
}

const making = new Map<string, Promise<Conformed>>();

/** The samples a sound is mixed from: its file conformed (ops/sound-conform.ts), and with its noise taken out when its
 * first effect is a `<Denoise>`, worked out the first time and kept. */
export async function soundSamples(dir: string, file: string, effects?: readonly SoundEffect[]): Promise<Conformed> {
  return withDenoise(dir, file, denoiseOf(effects));
}

/** The conformed sound `file` with `d`'s noise taken out (none: as conformed). It is part of reading the sound, as
 * conforming it is: one process on one core (tract runs a model on one thread), a second of sound at a time, so a
 * render or a preview waits on it as on decoding the file, and takes no place in the proxies' queue (a render holds
 * that queue, so waiting in it there would wait for itself). */
export async function withDenoise(dir: string, file: string, d: Denoise | null): Promise<Conformed> {
  const c = await conformSound(dir, file);
  if (!d || c.frames === 0) return c;
  const out = path.join(path.dirname(c.file), `denoise-${d.model}-${+d.reduce.toFixed(1)}.f32`);
  if (fs.existsSync(out)) return { ...c, file: out };
  let p = making.get(out);
  if (p) return p;
  p = (async () => {
    if (!fs.existsSync(denoiseBinary())) throw new Error('taking noise out needs moga-denoise built: run cargo build --release -p moga-denoise in engine/');
    const args = [d.model, String(d.reduce), c.file, out];
    // fetched before it takes a place: a download is the network's work, not the computer's
    if (d.model === 'deepFilterNet3') args.push(await denoiseModel());
    await run(denoiseBinary(), args);
    addedToClip(path.dirname(out), fs.statSync(out).size);
    return { ...c, file: out };
  })().finally(() => making.delete(out));
  making.set(out, p);
  return p;
}

function run(bin: string, args: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, { stdio: ['ignore', 'ignore', 'pipe'] });
    let err = '';
    child.stderr.on('data', (b: Buffer) => (err += b.toString()));
    child.on('error', reject);
    child.on('close', (code) => (code ? reject(new Error(`moga-denoise: ${err.trim() || `exit ${code}`}`)) : resolve()));
  });
}
