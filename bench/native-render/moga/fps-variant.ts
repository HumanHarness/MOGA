// A copy of a project whose compositions play at another frame rate, timed the same: every "Nf" time scaled by the
// new rate over the old, so a scene moves as it did, drawn in more frames (a 60 fps scene as 120, say).
//   node fps-variant.ts <project> <out dir> <fps>
import fs from 'node:fs';
import path from 'node:path';
const [src, out, fps] = process.argv.slice(2);
fs.rmSync(out!, { recursive: true, force: true });
fs.cpSync(src!, out!, { recursive: true });
const dir = path.join(out!, 'compositions');
for (const f of fs.readdirSync(dir).filter((f) => f.endsWith('.json'))) {
  const doc = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
  const k = +fps! / (doc.meta?.fps || 30);
  const scale = (v: unknown): unknown =>
    typeof v === 'string' && /^-?\d+(\.\d+)?f$/.test(v)
      ? `${Math.round(parseFloat(v) * k)}f`
      : Array.isArray(v)
        ? v.map(scale)
        : v && typeof v === 'object'
          ? Object.fromEntries(Object.entries(v).map(([a, b]) => [a, scale(b)]))
          : v;
  const next = scale(doc) as typeof doc;
  next.meta.fps = +fps!;
  fs.writeFileSync(path.join(dir, f), JSON.stringify(next, null, 2));
}
console.log(`${out}: ${fps} fps`);
