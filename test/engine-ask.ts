// `moga-gpu --serve` on a project, asked in the engine protocol (engine/src/protocol.rs) as the preview's stage asks
// it: a composition loaded as it is on disk, what is drawn under a frame point (`hit`) and where elements are (`boxes`). For the tests and
// acceptance scripts that check what the stage answers (test/orbit-under-cursor.test.ts, scripts/test-kiko.ts --depth).
// Needs moga-gpu built (cd engine && cargo build --release --bin moga-gpu, or MOGA_GPU).
import { spawn } from 'node:child_process';
import path from 'node:path';
import type { Under } from '../core/pick-under.ts';
import type { PreviewBox } from '../core/preview-boxes.ts';
import type { CameraPoses, EngineViewpoint } from '../core/viewpoint.ts';
import { sourceFiles } from '../ops/engine-preview.ts';
import { engineBinary } from '../ops/engine-render.ts';

/** The engine serving the project in `dir`, one request at a time. */
export function serveEngine(dir: string) {
  const p = spawn(engineBinary(), ['--serve', '--media', dir], { stdio: ['pipe', 'pipe', 'ignore'] });
  const waiting: ((json: Record<string, unknown>) => void)[] = [];
  let buf = Buffer.alloc(0);
  let json: Buffer | null = null;
  p.stdout.on('data', (d: Buffer) => {
    buf = Buffer.concat([buf, d]);
    while (buf.length >= 4 && buf.length >= 4 + buf.readUInt32LE(0)) {
      const part = buf.subarray(4, 4 + buf.readUInt32LE(0));
      buf = buf.subarray(4 + part.length);
      if (!json) json = Buffer.from(part);
      else {
        const said = JSON.parse(json.toString()) as Record<string, unknown>;
        json = null;
        waiting.shift()?.(said);
      }
    }
  });
  const frame = (b: Buffer) => {
    const len = Buffer.alloc(4);
    len.writeUInt32LE(b.length);
    return [len, b];
  };
  const ask = <T>(req: object) =>
    new Promise<T>((ok, fail) => {
      waiting.push((a) => (a?.error ? fail(new Error(String(a.error))) : ok(a as T)));
      p.stdin.write(Buffer.concat([...frame(Buffer.from(JSON.stringify(req))), ...frame(Buffer.alloc(0))]));
    });
  let rate: { num: number; den: number } = { num: 30, den: 1 };
  return {
    /** The composition as it is on disk now. */
    async load(rel: string) {
      const src = sourceFiles(path.join(dir, rel));
      await ask({ op: 'load', entry: src.entry, files: src.files });
      rate = (await ask<{ rate: { num: number; den: number } }>({ op: 'meta' })).rate;
    },
    /** What is drawn under a frame point at `t`, as the preview's stage asks it. */
    hit: (t: number, [x, y]: [number, number]) => ask<Under[]>({ op: 'hit', at: { frame: Math.round((t * rate.num) / rate.den), rate }, x, y }),
    /** Where the elements named are drawn at `t` (core/preview-boxes.ts PreviewBox, with `depth` for one in depth). */
    boxes: (t: number, ids: string[]) => ask<PreviewBox[]>({ op: 'boxes', at: { frame: Math.round((t * rate.num) / rate.den), rate }, ids }),
    /** Drawn, measured and hit from a viewpoint of the Studio's in place of the composition's cameras, or from them
     * again (null), until the next load (#1769). */
    viewpoint: (viewpoint: EngineViewpoint | null) => ask<Record<string, never>>({ op: 'viewpoint', viewpoint }),
    /** Where each camera stands at the frames asked (core/viewpoint.ts CameraPoses). */
    poses: (frames: number[]) => ask<CameraPoses>({ op: 'cameraPoses', frames }),
    /** The composition's frame rate, as the last load said. */
    rate: () => rate,
    close: () => p.stdin.end(),
  };
}
