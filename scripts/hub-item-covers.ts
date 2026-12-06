// Gives the items of bundles published before item covers were made at publish time (hub_publish, ops/item-covers.ts)
// covers of their own: each component's frame and each colour look's scene, so the market's card for an item shows it.
// Reads the newest version of every bundle from D1 and its package from the bucket (R2, not the public URL: no
// download is counted), imports it into a scratch project, makes the covers there and sends them to the Hub as MOGA.
//
//   node scripts/hub-item-covers.ts            lists what it would cover (nothing changes on the Hub)
//   node scripts/hub-item-covers.ts --apply    makes and sends them as MOGA (a person who runs the Hub signed in)
//
// Run scripts/hub-items.ts first, so every version lists its items. Run it again any time: an item with a cover is
// left as it is.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { importBundle } from '../ops/bundles.ts';
import { createContext } from '../ops/context.ts';
import { itemCovers, type ItemCover } from '../ops/item-covers.ts';
import type { PackageItem } from '../ops/package-format.ts';
// the operations, which a component's cover runs (preview_component)
import '../ops/registry.ts';

export type CoverRow = { name: string; version: string; hash: string; items: string | null };
export const BUNDLES = `SELECT v.name, v.version, v.hash, v.items FROM versions v JOIN packages p ON p.name = v.name AND p.latest = v.version WHERE p.kind = 'bundle'`;

/** The items of a version that could have a cover and have none: its components and colour looks. */
export const uncovered = (r: CoverRow) =>
  (JSON.parse(r.items ?? '[]') as PackageItem[]).filter((i) => (i.kind === 'component' || i.kind === 'lut') && !i.previews?.length);

/** A bundle's missing covers, made in a scratch project it is imported into. */
export async function coversOf(bytes: Uint8Array, want: { kind: string; name: string }[], warnings: string[]): Promise<ItemCover[]> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-item-covers-'));
  try {
    fs.writeFileSync(path.join(dir, 'moga.json'), JSON.stringify({ name: 'covers' }));
    const ctx = createContext(dir);
    importBundle(ctx.project, bytes);
    return await itemCovers(ctx, want, warnings);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

const HUB = path.join(import.meta.dirname, '..', 'hub');
const exec = (args: string[]) => {
  const r = spawnSync('pnpm', ['exec', 'wrangler', ...args], { cwd: HUB, encoding: 'utf8', maxBuffer: 64 << 20 });
  if (r.status) throw new Error(r.stderr || r.stdout);
  return r.stdout;
};

if (import.meta.main) {
  const apply = process.argv.includes('--apply');
  const hub = { ...(await import('../ops/hub.ts')), ...(await import('../ops/hub-covers.ts')) };
  if (apply) hub.actAsMoga();
  const rows = (JSON.parse(exec(['d1', 'execute', 'moga-hub', '--remote', '--json', '--command', BUNDLES])) as { results: CoverRow[] }[])[0].results;
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-item-covers-pkg-'));
  let sent = 0;
  for (const r of rows) {
    const want = uncovered(r);
    if (!want.length) continue;
    console.log(`${r.name}@${r.version}: ${want.map((i) => `${i.kind}:${i.name}`).join(', ')}`);
    if (!apply) continue;
    const file = path.join(tmp, `${r.hash}.mogapkg`);
    exec(['r2', 'object', 'get', `moga-hub/blobs/${r.hash}.mogapkg`, '--remote', '--file', file]);
    const warnings: string[] = [];
    for (const c of await coversOf(new Uint8Array(fs.readFileSync(file)), want, warnings)) {
      try {
        await hub.setItemCover(r.hash, c.kind, c.name, c.theme, c.png);
        sent++;
      } catch (e) {
        warnings.push(`${c.name} (${c.theme}) was not sent: ${(e as Error).message}`);
      }
    }
    for (const w of warnings) console.log(`  ${w}`);
  }
  fs.rmSync(tmp, { recursive: true, force: true });
  console.log(apply ? `sent ${sent} covers` : 'nothing sent: --apply makes and sends them');
}
