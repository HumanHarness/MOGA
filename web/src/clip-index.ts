// A baked second's index for the web version's preview (runtime/footage.ts), as ops/references.ts footageIndex makes
// it from ffprobe on the desktop: each sample's place in the file, its size, whether it is a key frame and its time,
// and the sample behind each frame. Read with mediabunny; a sample's place is found by its bytes, from where the one
// before it ended (an MP4 the tab wrote holds its samples one after another, in decode order).
import { Buffer } from 'buffer';
import { ALL_FORMATS, BufferSource, EncodedPacketSink, Input } from 'mediabunny';
import fs from './node/fs.ts';
import { readRange } from './node/handles.ts';
import type { FootageIndex } from '../../ops/references.ts';

const kept = new Map<string, FootageIndex | null>();

export async function clipIndex(f: string, fps: number): Promise<FootageIndex | null> {
  const st = fs.statSync(f);
  const key = `${f}-${st.size}-${Math.round(st.mtimeMs)}@${fps}`;
  if (kept.has(key)) return kept.get(key)!;
  const bytes = Buffer.from(await readRange(fs, f, 0, st.size - 1));
  const input = new Input({ source: new BufferSource(bytes), formats: ALL_FORMATS });
  const v = await input.getPrimaryVideoTrack();
  const cfg = v && (await v.getDecoderConfig());
  let out: FootageIndex | null = null;
  if (v && cfg) {
    const samples: FootageIndex['samples'] = [];
    let at = 0;
    for await (const p of new EncodedPacketSink(v).packets()) {
      const o = bytes.indexOf(Buffer.from(p.data.buffer, p.data.byteOffset, p.data.byteLength), at);
      if (o < 0) {
        samples.length = 0;
        break;
      }
      samples.push({ o, s: p.data.byteLength, k: p.type === 'key', t: p.timestamp });
      at = o + p.data.byteLength;
    }
    if (samples.length) {
      // the frame at n / fps shows the last sample presented by then
      const shown = samples.map((x) => x.t).sort((a, b) => a - b);
      const n = Math.max(1, Math.round((await input.computeDuration()) * fps));
      const frames: number[] = [];
      for (let k = 0, p = 0; k < n; k++) {
        while (p + 1 < shown.length && shown[p + 1]! <= k / fps + 1e-6) p++;
        frames.push(p);
      }
      const d = cfg.description;
      const desc = d ? Buffer.from(ArrayBuffer.isView(d) ? new Uint8Array(d.buffer, d.byteOffset, d.byteLength) : new Uint8Array(d)) : Buffer.alloc(0);
      out = { codec: cfg.codec, description: desc.toString('base64'), width: v.codedWidth, height: v.codedHeight, samples, frames };
    }
  }
  input.dispose?.();
  kept.set(key, out);
  return out;
}
