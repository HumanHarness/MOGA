// Local preview only. The native reader (engine/src/media/proxy.rs) uses the same
// source fingerprint and completion record. A legacy folder named for only a base
// name, length and mtime cannot establish which source its frames came from.
import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { addedToClip, claimProxy, proxyInUse, usedClip } from './footage-cache.ts';
import { openh264Args } from './openh264.ts';
import type { ProxyFormat, ProxySize, ProxySpec } from './proxy-work.ts';
import { referenceFile } from './references.ts';

export type Encoder = 'h264_videotoolbox' | 'h264_nvenc' | 'h264_vaapi' | 'libx264' | 'libopenh264' | 'prores_ks' | 'dnxhd';
const quality: Record<Encoder, string[]> = {
  h264_videotoolbox: ['-b:v', '5M'],
  h264_nvenc: ['-preset', 'p4', '-rc', 'vbr', '-cq', '23', '-b:v', '0', '-forced-idr', '1'],
  h264_vaapi: ['-qp', '23'],
  libx264: ['-preset', 'veryfast', '-crf', '23'],
  libopenh264: openh264Args(23),
  prores_ks: ['-profile:v', '0'],
  dnxhd: ['-profile:v', 'dnxhr_lb'],
};
const formats = {
  h264: { ext: '.mp4', codec: 'h264', pixFmt: 'yuv420p', tag: 'avc1', profile: '' },
  prores: { ext: '.mov', codec: 'prores', pixFmt: 'yuv422p10le', tag: 'apco', profile: 'Proxy' },
  dnxhr: { ext: '.mov', codec: 'dnxhd', pixFmt: 'yuv422p', tag: 'AVdh', profile: 'DNXHR LB' },
};
const formatOf = (encoder: Encoder): ProxyFormat => (encoder === 'prores_ks' ? 'prores' : encoder === 'dnxhd' ? 'dnxhr' : 'h264');
const sizes: ProxySize[] = [720, 540, 1080];

/**
 * ffmpeg's arguments for a proxy of `f`. A source in full range (`fullRange`) keeps it in an H.264 proxy, which tags it:
 * its values are not squeezed into limited range, so a clip in camera Log, whose curve is read from its code values
 * as recorded (engine/src/yuv.rs `Planes::codes`), reads the same from its proxy. ProRes and DNxHR proxies are limited
 * range whatever is asked (their encoders' own), so a full-range source's values are squeezed into it there.
 * `vaapi` is the render node `h264_vaapi` encodes on (`vaapiNode`).
 */
export function proxyArgs(
  f: string,
  to: string,
  timeBase: string,
  encoder: Encoder = 'libx264',
  size: ProxySize = 720,
  fullRange = false,
  vaapi?: string,
): string[] {
  const format = formatOf(encoder);
  const { pixFmt, tag } = formats[format];
  const long = (size * 16) / 9;
  // The filter sees the upright picture after autorotation. Scale adjusts SAR
  // for the rounding to even dimensions, keeping the displayed aspect ratio.
  const ratio = `min(1,min(if(gte(dar,1),${long},${size})/iw,if(gte(dar,1),${size},${long})/ih))`;
  const range = fullRange && format === 'h264' ? ':out_range=pc' : '';
  const scale = `scale='2*trunc(iw*${ratio}/2)':'2*trunc(ih*${ratio}/2)'${range}`;
  const pixel = encoder === 'h264_vaapi' ? 'format=nv12,hwupload' : `format=${pixFmt}`;
  return [
    '-v',
    'error',
    '-nostdin',
    '-y',
    '-filter_threads',
    '2',
    '-threads',
    '2',
    ...(vaapi ? ['-vaapi_device', vaapi] : []),
    '-i',
    f,
    '-map',
    '0:v:0',
    '-an',
    '-sn',
    '-dn',
    '-fps_mode',
    'passthrough',
    // Pass the stream ratio directly. FFmpeg versions disagree on the shorthand for the demuxer time base.
    '-enc_time_base',
    timeBase,
    '-vf',
    `${scale},${pixel}`,
    '-c:v',
    encoder,
    '-threads',
    '2',
    ...quality[encoder],
    ...(format === 'h264' ? ['-bf', '0', '-force_key_frames', 'expr:gte(t,n_forced*0.5)'] : []),
    '-tag:v',
    tag,
    '-movflags',
    '+faststart',
    to,
  ];
}

function fingerprint(source: string) {
  const file = fs.realpathSync.native(source);
  const st = fs.statSync(file, { bigint: true });
  return createHash('sha256').update(`${file}\0${st.size}\0${st.mtimeNs}\0${st.ctimeNs}`).digest('hex');
}

function variant(dir: string, src: string, spec: ProxySpec, source: string, key: string) {
  const root = path.join(dir, 'out', 'footage');
  const id = `v2-${key}-${spec.size}-${spec.format}`;
  const out = path.join(root, id + '.proxy');
  return {
    dir,
    src,
    spec,
    source,
    id,
    out,
    file: path.join(out, 'proxy' + formats[spec.format].ext),
    probe: path.join(out, 'proxy.probe.json'),
    sourceProbe: path.join(root, key + '.probe.json'),
  };
}

export function proxyVariant(dir: string, src: string, spec: ProxySpec) {
  const source = referenceFile(dir, src);
  return variant(dir, src, spec, source, fingerprint(source));
}

export type ProxyVariant = ReturnType<typeof proxyVariant>;
type Timing = { times: number[]; end: number };
export type ProxyProbe = Timing & {
  width: number;
  height: number;
  codec: string;
  pixFmt: string;
  profile?: string;
  auto?: boolean;
  rotation?: number;
  sar?: number;
  tag?: string;
  hasBFrames?: number;
  keyframes?: number[];
};
type Completion = Timing &
  ProxySpec & {
    id: string;
    width: number;
    height: number;
    encoder: Encoder;
    bytes: number;
    modified: string;
    auto: boolean;
    frames: number;
  };

function validTiming({ times, end }: Timing) {
  return (
    Array.isArray(times) &&
    times.length > 0 &&
    times.every((t, i) => Number.isFinite(t) && (!i || t > times[i - 1])) &&
    Number.isFinite(end) &&
    end >= times.at(-1)!
  );
}

function fits({ width, height }: { width: number; height: number }, size: ProxySize) {
  return (
    [width, height].every((d) => Number.isInteger(d) && d > 0 && d % 2 === 0) && Math.min(width, height) <= size && Math.max(width, height) <= (size * 16) / 9
  );
}

// The same index can issue many byte-range requests. Keep the parsed timing
// maps of the last few videos, invalidating each whenever its marker changes.
const markers = new Map<string, { version: string; data: Completion }>();

/** A marker is valid only against this source version, encoding policy and finished file. */
export function readVariant(v: ProxyVariant): Completion | null {
  if (!fs.existsSync(v.file)) return null;
  try {
    return proxyVariant(v.dir, v.src, v.spec).id === v.id ? completed(v) : null;
  } catch {
    return null;
  }
}

function completed(v: ProxyVariant): Completion | null {
  try {
    const marker = path.join(v.out, 'done');
    const stat = fs.lstatSync(marker, { bigint: true, throwIfNoEntry: false });
    if (!stat?.isFile()) return null;
    const version = `${stat.ino}/${stat.size}/${stat.mtimeNs}/${stat.ctimeNs}`;
    const cached = markers.get(marker);
    let data: Completion;
    if (cached?.version === version) data = cached.data;
    else {
      data = JSON.parse(fs.readFileSync(marker, 'utf8'));
      if (
        data.id !== v.id ||
        data.format !== v.spec.format ||
        data.size !== v.spec.size ||
        typeof data.auto !== 'boolean' ||
        !Object.hasOwn(quality, data.encoder) ||
        formatOf(data.encoder) !== v.spec.format ||
        !fits(data, data.size) ||
        !validTiming(data) ||
        data.frames !== data.times.length
      )
        return null;
      // As many active readers as the native preview permits.
      if (markers.size >= 16) markers.delete(markers.keys().next().value!);
      markers.set(marker, { version, data });
    }
    const st = fs.lstatSync(v.file, { bigint: true });
    if (!st.isFile() || data.bytes <= 0 || Number(st.size) !== data.bytes || st.mtimeNs.toString() !== data.modified) return null;
    // A killed writer may have published successfully but left the native
    // reader waiting for the claim to go away.
    if (fs.existsSync(v.out + '.writer')) claimProxy(v.out)?.();
    return data;
  } catch {
    return null;
  }
}

/** A pinned index addresses only its own bytes, even after preferences change. */
export function selectVariant(dir: string, src: string, spec: ProxySpec, pinnedId?: string): ProxyVariant | null {
  const source = referenceFile(dir, src);
  const key = fingerprint(source);
  for (const size of new Set([spec.size, ...sizes])) {
    const v = variant(dir, src, { size, format: spec.format }, source, key);
    if ((pinnedId === undefined || pinnedId === v.id) && completed(v)) {
      usedClip(v.out);
      return v;
    }
  }
  return null;
}

type Encoded = { encoder: Encoder; source: ProxyProbe; proxy: ProxyProbe };
function validate({ size, format }: ProxySpec, { source, proxy, encoder }: Encoded) {
  const expected = formats[format];
  if (
    formatOf(encoder) !== format ||
    proxy.codec !== expected.codec ||
    proxy.pixFmt !== expected.pixFmt ||
    (expected.profile && proxy.profile !== expected.profile) ||
    (proxy.tag && proxy.tag !== expected.tag) ||
    proxy.hasBFrames
  )
    throw new Error('Unexpected proxy codec, profile or pixel format');
  const turned = Math.abs(source.rotation ?? 0) % 180 === 90;
  const w = turned ? source.height : source.width;
  const h = turned ? source.width : source.height;
  const aspect = (w / h) * (turned ? 1 / (source.sar || 1) : source.sar || 1);
  const long = (size * 16) / 9;
  const scale = Math.min(1, (aspect >= 1 ? long : size) / w, (aspect >= 1 ? size : long) / h);
  if (
    !fits(proxy, size) ||
    proxy.rotation ||
    Math.abs(proxy.width - w * scale) >= 2 ||
    Math.abs(proxy.height - h * scale) >= 2 ||
    proxy.width > w ||
    proxy.height > h ||
    Math.abs(((proxy.width / proxy.height) * (proxy.sar || 1)) / aspect - 1) > 0.002
  )
    throw new Error('Unexpected proxy dimensions, display orientation or aspect ratio');
  // The MOV/MP4 timescale may round timestamps. Compare every presentation time
  // relative to the first one, retaining the source's own end and final duration.
  if (
    !validTiming(source) ||
    !validTiming(proxy) ||
    source.times.length !== proxy.times.length ||
    source.times.some((t, i) => Math.abs(t - source.times[0] - (proxy.times[i] - proxy.times[0])) > 0.0001)
  )
    throw new Error('Proxy frames do not match the source in presentation order');
  if (proxy.keyframes && (proxy.keyframes[0] !== proxy.times[0] || (format !== 'h264' && proxy.keyframes.length !== proxy.times.length)))
    throw new Error('Unexpected proxy keyframes');
}

function flush(file: string) {
  const fd = fs.openSync(file, 'r+');
  try {
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
}

/** One writer per version across processes. Publication is the final rename,
 * after the frame map and fully written media have both reached disk. */
export async function writeVariant(v: ProxyVariant, signal: AbortSignal, encodeAndProbe: (tmp: string) => Promise<Encoded>): Promise<string> {
  fs.mkdirSync(path.dirname(v.out), { recursive: true });
  signal.throwIfAborted();
  let release;
  while (!(release = claimProxy(v.out))) await delay(100, undefined, { signal });
  const tmp = path.join(v.out, `.part-${process.pid}.${randomUUID()}${path.extname(v.file)}`);
  const marker = path.join(v.out, 'done');
  try {
    fs.mkdirSync(v.out, { recursive: true });
    if (proxyVariant(v.dir, v.src, v.spec).id !== v.id) throw new Error('Proxy source changed before encoding');
    if (completed(v)) {
      usedClip(v.out);
      return v.file;
    }
    const result = await encodeAndProbe(tmp);
    signal.throwIfAborted();
    validate(v.spec, result);
    const { source, proxy, encoder } = result;
    const st = fs.statSync(tmp, { bigint: true });
    if (!st.size) throw new Error('The encoded proxy is empty');
    flush(tmp);
    const data: Completion = {
      id: v.id,
      size: v.spec.size,
      format: v.spec.format,
      width: proxy.width,
      height: proxy.height,
      encoder,
      bytes: Number(st.size),
      modified: st.mtimeNs.toString(),
      times: source.times,
      end: source.end,
      frames: source.times.length,
      auto: source.auto ?? true,
    };
    fs.writeFileSync(tmp + '.done', JSON.stringify(data), { flush: true });
    signal.throwIfAborted();
    if (proxyVariant(v.dir, v.src, v.spec).id !== v.id) throw new Error('Proxy source changed during encoding');
    if (proxyInUse(v.out)) throw new Error('A preview is still reading this proxy');
    fs.rmSync(marker, { force: true });
    fs.rmSync(v.probe, { force: true });
    fs.renameSync(tmp, v.file);
    fs.renameSync(tmp + '.done', marker);
    addedToClip(v.out, data.bytes);
    return v.file;
  } finally {
    try {
      for (const file of [tmp, tmp + '.done', tmp + '.probe.json']) fs.rmSync(file, { force: true });
    } finally {
      release();
    }
  }
}
