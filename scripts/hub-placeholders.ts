// Backfills MOGA Hub's placeholders (migration 0006): every version's packed covers and every chosen cover published
// before placeholders were worked out at publish time get theirs now. Reads the rows that lack one from D1, fetches
// each picture from the Hub's public URLs, works the ThumbHash out here (ops/placeholder.ts) and writes the UPDATEs.
//
//   node scripts/hub-placeholders.ts            writes out/hub-placeholders.sql (nothing changes on the Hub)
//   node scripts/hub-placeholders.ts --apply    also runs it on the Hub's D1 (wrangler, signed in to Cloudflare)
//
// Run it again any time: it only looks at rows that still have none (a picture it cannot read stays without).
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { placeholderOf } from '../ops/placeholder.ts';

export type VersionRow = { name: string; version: string; hash: string; previews: string | null };
export type CoverRow = { name: string; cover: string };

/** The SELECTs that find what has no placeholder yet. */
export const MISSING = {
  versions: `SELECT name, version, hash, previews FROM versions WHERE placeholders IS NULL AND previews IS NOT NULL AND previews != '[]'`,
  covers: `SELECT name, cover FROM packages WHERE cover IS NOT NULL AND cover_placeholder IS NULL`,
};

const q = (s: string) => `'${s.replace(/'/g, "''")}'`;

/** The UPDATEs that give these rows their placeholders, each picture fetched from the Hub at `base`. */
export async function backfill(base: string, versions: VersionRow[], covers: CoverRow[], get = fetch): Promise<string[]> {
  const read = async (url: string) => {
    const r = await get(url);
    return r.ok ? placeholderOf(new Uint8Array(await r.arrayBuffer())) : undefined;
  };
  const out: string[] = [];
  for (const v of versions) {
    const p: Record<string, string> = {};
    for (const file of JSON.parse(v.previews ?? '[]') as string[]) {
      const got = await read(`${base}/v1/previews/${v.hash}/${file}`);
      if (got) p[file.replace(/\.png$/, '')] = got;
    }
    if (Object.keys(p).length) out.push(`UPDATE versions SET placeholders = ${q(JSON.stringify(p))} WHERE name = ${q(v.name)} AND version = ${q(v.version)};`);
  }
  for (const c of covers) {
    const got = await read(`${base}/v1/${c.cover}`);
    // only while the same cover is there: one chosen meanwhile brought its own
    if (got) out.push(`UPDATE packages SET cover_placeholder = ${q(got)} WHERE name = ${q(c.name)} AND cover = ${q(c.cover)};`);
  }
  return out;
}

const HUB = path.join(import.meta.dirname, '..', 'hub');
const wrangler = (args: string[]) => {
  const r = spawnSync('pnpm', ['exec', 'wrangler', 'd1', 'execute', 'moga-hub', '--remote', ...args], { cwd: HUB, encoding: 'utf8', maxBuffer: 64 << 20 });
  if (r.status) throw new Error(r.stderr || r.stdout);
  return r.stdout;
};
const rows = <T>(sql: string): T[] => (JSON.parse(wrangler(['--json', '--command', sql])) as { results: T[] }[])[0].results;

if (import.meta.main) {
  const base = process.env.MOGA_HUB_URL ?? 'https://hub.trymoga.app';
  const versions = rows<VersionRow>(MISSING.versions);
  const covers = rows<CoverRow>(MISSING.covers);
  console.log(`${versions.length} versions and ${covers.length} chosen covers have no placeholder`);
  const sql = await backfill(base, versions, covers);
  const file = path.join(import.meta.dirname, '..', 'out', 'hub-placeholders.sql');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, sql.join('\n') + '\n');
  console.log(`${sql.length} updates in ${path.relative(process.cwd(), file)}`);
  if (process.argv.includes('--apply') && sql.length) {
    wrangler(['--file', file, '--yes']);
    console.log('applied');
  }
}
