// Cuts the component covers already on the Hub to what each component draws, as publishing does now (coverOf trims) and
// as the library's cards show them, so a small component fills the market's card instead of sitting in the middle of
// a 1920×1080 frame. For the newest version of every component package and bundle: the package's packed covers
// (a component package's, or a bundle's first component's) and each component item's own cover.
//
// Reads D1 and the package from the bucket (R2, not the public URL: no download is counted), imports it into a scratch
// project, makes the covers there, and writes them where the Hub keeps them, with their thumbnails (ops/thumb.ts) and
// placeholders, straight to R2 and D1 with wrangler (the Hub has no route to replace a packed cover). The covers they
// replace are saved first under out/recut-covers/<name>/before/, with the new ones under after/, to compare or put back.
//
//   node scripts/hub-recut-covers.ts                 makes the new covers and saves both sides (nothing changes on the Hub)
//   node scripts/hub-recut-covers.ts --apply         and writes them to the Hub
//   node scripts/hub-recut-covers.ts --only <name>   one package (repeatable)
//
// Needs CLOUDFLARE_API_TOKEN for the Hub's account, and Chromium. Run it again any time: a cover already cut comes out
// the same.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createContext } from '../ops/context.ts';
import { coverOf, fit } from '../ops/item-covers.ts';
import { runOperation } from '../ops/operation.ts';
import type { PackageItem } from '../ops/package-format.ts';
import { placeholderOf } from '../ops/placeholder.ts';
import { thumbFile, thumbOf } from '../ops/thumb.ts';
// the operations, which a cover runs (preview_component, import_package)
import '../ops/registry.ts';

type Row = {
  name: string;
  kind: string;
  version: string;
  hash: string;
  previews: string | null;
  items: string | null;
  placeholders: string | null;
  thumbs: string | null;
};
type Item = PackageItem & { placeholders?: Record<string, string>; thumbs?: Record<string, string> };
const THEMES = ['light', 'dark'] as const;

const HUB = path.join(import.meta.dirname, '..', 'hub');
const wrangler = (args: string[], input?: Uint8Array) => {
  const r = spawnSync('pnpm', ['exec', 'wrangler', ...args], { cwd: HUB, encoding: 'buffer', maxBuffer: 64 << 20, input });
  if (r.status) throw new Error(r.stderr.toString() || r.stdout.toString());
  return r.stdout.toString();
};
const d1 = <T>(sql: string): T[] =>
  (JSON.parse(wrangler(['d1', 'execute', 'moga-hub', '--remote', '--json', '--command', sql])) as { results: T[] }[])[0]!.results;
const q = (s: string) => `'${s.replaceAll("'", "''")}'`;
const r2Get = (key: string, file: string) => {
  try {
    wrangler(['r2', 'object', 'get', `moga-hub/${key}`, '--remote', '--file', file]);
    return true;
  } catch {
    return false;
  }
};
const r2Put = (key: string, file: string, type: string) =>
  wrangler(['r2', 'object', 'put', `moga-hub/${key}`, '--remote', '--file', file, '--content-type', type]);
/** The start of a thumbnail's sha256, as the Hub names it (?v=). */
const thumbVersion = async (b: Uint8Array) =>
  Buffer.from(await crypto.subtle.digest('SHA-256', b as Uint8Array<ArrayBuffer>))
    .toString('hex')
    .slice(0, 12);

/** A package imported into a scratch project, to draw its components there. */
async function scratch<T>(bytes: Uint8Array, run: (ctx: ReturnType<typeof createContext>) => Promise<T>): Promise<T> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-recut-'));
  fs.writeFileSync(path.join(dir, 'moga.json'), JSON.stringify({ name: 'covers' }));
  const ctx = createContext(dir);
  try {
    await runOperation('import_package', { data: Buffer.from(bytes).toString('base64') }, ctx);
    return await run(ctx);
  } finally {
    await ctx.renderer.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

/** A component's tag in the scratch project: its item name, or the one import gave it. */
const tagIn = (ctx: ReturnType<typeof createContext>, name: string) => (ctx.project.components()[name] ? name : undefined);

if (import.meta.main) {
  const apply = process.argv.includes('--apply');
  const only = process.argv.flatMap((a, i, all) => (all[i - 1] === '--only' ? [a] : []));
  const out = path.join(import.meta.dirname, '..', 'out', 'recut-covers');
  const rows = d1<Row>(
    `SELECT p.name, p.kind, v.version, v.hash, v.previews, v.items, v.placeholders, v.thumbs FROM packages p JOIN versions v ON v.name = p.name AND v.version = p.latest WHERE p.kind IN ('component', 'bundle')`,
  ).filter((r) => !only.length || only.includes(r.name));
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-recut-pkg-'));
  let written = 0;
  for (const r of rows) {
    const items = JSON.parse(r.items ?? '[]') as Item[];
    const comps = items.filter((i) => i.kind === 'component');
    const packed = (JSON.parse(r.previews ?? '[]') as string[]).length > 0;
    const covered = comps.filter((i) => i.previews?.length);
    if (!comps.length || (!packed && !covered.length)) continue;
    const pkg = path.join(tmp, `${r.hash}.mogapkg`);
    if (!r2Get(`blobs/${r.hash}.mogapkg`, pkg)) {
      console.log(`${r.name}@${r.version}: its package is not in the bucket, left as it is`);
      continue;
    }
    const dir = path.join(out, r.name.replace(/^@/, '').replace('/', '__'));
    fs.mkdirSync(path.join(dir, 'before'), { recursive: true });
    fs.mkdirSync(path.join(dir, 'after'), { recursive: true });
    const warnings: string[] = [];
    // the package's own covers, then each component item's: { where it is kept, the new PNG }
    const made = await scratch(new Uint8Array(fs.readFileSync(pkg)), async (ctx) => {
      const got: { key: string; label: string; theme: string; png: Uint8Array; item?: Item }[] = [];
      const first = comps[0] && tagIn(ctx, comps[0].name);
      if (packed && first) {
        const c = await coverOf(ctx, first, warnings);
        for (const t of THEMES)
          if (c?.[`${t}.png`]) got.push({ key: `previews/${r.hash}/${t}.png`, label: `package-${t}`, theme: t, png: fit(c[`${t}.png`]!) });
      }
      for (const it of covered) {
        const tag = tagIn(ctx, it.name);
        if (!tag) {
          warnings.push(`${it.name}: not a component once imported`);
          continue;
        }
        const c = await coverOf(ctx, tag, warnings);
        for (const t of THEMES)
          if (c?.[`${t}.png`] && it.previews?.includes(t))
            got.push({ key: `previews/${r.hash}/items/component/${it.name}/${t}.png`, label: `${it.name}-${t}`, theme: t, png: fit(c[`${t}.png`]!), item: it });
      }
      return got;
    });
    for (const m of made) {
      r2Get(m.key, path.join(dir, 'before', `${m.label}.png`));
      fs.writeFileSync(path.join(dir, 'after', `${m.label}.png`), m.png);
    }
    console.log(`${r.name}@${r.version}: ${made.length} covers cut${apply ? '' : ` (saved in ${path.relative(process.cwd(), dir)})`}`);
    for (const w of warnings) console.log(`  ${w}`);
    if (!apply) continue;
    // the package's: its PNGs, thumbnails, and their placeholders and thumbnails' versions in D1
    const placeholders = JSON.parse(r.placeholders ?? '{}') as Record<string, string>;
    const thumbs = JSON.parse(r.thumbs ?? '{}') as Record<string, string>;
    for (const m of made) {
      const file = path.join(dir, 'after', `${m.label}.png`);
      const webp = await thumbOf(m.png);
      const webpFile = file.replace(/\.png$/, '.640.webp');
      fs.writeFileSync(webpFile, webp);
      r2Put(m.key, file, 'image/png');
      r2Put(m.key.replace(/[^/]+\.png$/, thumbFile(m.theme)), webpFile, 'image/webp');
      const ph = await placeholderOf(m.png);
      const v = await thumbVersion(webp);
      if (m.item) {
        m.item.thumbs = { ...m.item.thumbs, [m.theme]: v };
        if (ph) m.item.placeholders = { ...m.item.placeholders, [m.theme]: ph };
      } else {
        thumbs[m.theme] = v;
        if (ph) placeholders[m.theme] = ph;
      }
      written++;
    }
    const pkgMade = made.some((m) => !m.item);
    const sets = [
      ...(pkgMade ? [`thumbs = ${q(JSON.stringify(thumbs))}`, `placeholders = ${q(JSON.stringify(placeholders))}`] : []),
      ...(made.some((m) => m.item) ? [`items = ${q(JSON.stringify(items))}`] : []),
    ];
    // every version with this content shows the same covers
    if (sets.length) d1(`UPDATE versions SET ${sets.join(', ')} WHERE hash = ${q(r.hash)}`);
  }
  fs.rmSync(tmp, { recursive: true, force: true });
  console.log(apply ? `wrote ${written} covers` : `nothing written: --apply writes them (see ${path.relative(process.cwd(), out)})`);
}
