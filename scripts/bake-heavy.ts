// Bake heavy stretches of a composition (runtime/baked.ts): each from–to is rendered frame-exact into an MP4 under
// baked/, and baked/index.json lists it with the key of the document it was baked from (core/bake-key.ts). The stage
// plays it over the page while playing through that stretch. Run it again after an edit: a changed key is baked anew.
//   node scripts/bake-heavy.ts <project dir> <composition> <from>-<to> [<from>-<to> ...] [--theme light|dark]
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createContext } from '../ops/context.ts';
import { bakeKey } from '../core/bake-key.ts';

const args = process.argv.slice(2);
const themeAt = args.indexOf('--theme');
const theme = themeAt >= 0 ? args.splice(themeAt, 2)[1]! : undefined;
const [dir, composition, ...spans] = args;
if (!dir || !composition || !spans.length) throw new Error('usage: bake-heavy.ts <project dir> <composition> <from>-<to> ...');
const root = path.resolve(dir);
const c = createContext(root).project.compiled({ composition });
const th = theme ?? c.meta.theme ?? 'light';
const key = bakeKey(c, th);
const indexFile = path.join(root, 'baked/index.json');
fs.mkdirSync(path.dirname(indexFile), { recursive: true });
const index: { key: string; from: number; to: number; src: string; composition?: string }[] = fs.existsSync(indexFile)
  ? JSON.parse(fs.readFileSync(indexFile, 'utf8'))
  : [];
const cli = path.join(import.meta.dirname, '../cli/moga.ts');
for (const span of spans) {
  const [from, to] = span.split('-').map(Number);
  // frame-aligned, so the video's first frame is the page's frame at `from`
  const fps = c.meta.fps;
  const a = Math.round(from! * fps) / fps,
    b = Math.round(to! * fps) / fps;
  const src = `baked/${composition}-${key}-${a.toFixed(3)}-${b.toFixed(3)}.mp4`;
  execFileSync(
    'node',
    [
      cli,
      'render',
      composition,
      '--from',
      String(a),
      '--to',
      String(b),
      '--out',
      src,
      '--encode',
      '{"crf":12,"keyframe":1}',
      ...(theme ? ['--theme', theme] : []),
    ],
    { cwd: root, stdio: 'inherit' },
  );
  const rest = index.filter((s) => !(s.composition === composition && s.from === a && s.to === b));
  rest.push({ composition, key, from: a, to: b, src });
  index.splice(0, index.length, ...rest);
  console.log(`baked ${composition} ${a}–${b} s → ${src}`);
}
fs.writeFileSync(indexFile, JSON.stringify(index, null, 2) + '\n');
