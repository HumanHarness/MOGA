// Backfills MOGA Hub's items (migration 0007): every version published before items were worked out at publish time
// gets the list of what it holds (ops/package-format.ts itemsOf), so the market lists a bundle's items on their own.
// Reads the rows that lack one from D1, reads each package from the bucket (R2, not the public URL: a backfill is no
// download), checks it as an import does and writes the UPDATEs.
//
//   node scripts/hub-items.ts            writes out/hub-items.sql (nothing changes on the Hub)
//   node scripts/hub-items.ts --apply    also runs it on the Hub's D1 (wrangler, signed in to Cloudflare)
//
// Run it again any time: it only looks at rows that still have none (a package that does not read stays without).
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { itemsOf, readAny } from '../ops/package-format.ts';

export type ItemsRow = { name: string; version: string; hash: string };
export const MISSING_ITEMS = `SELECT name, version, hash FROM versions WHERE items IS NULL`;

const q = (s: string) => `'${s.replace(/'/g, "''")}'`;

/** The UPDATEs that give these versions their items, each package's bytes read with `get` (null: not there). */
export async function backfillItems(rows: ItemsRow[], get: (hash: string) => Promise<Uint8Array | null>): Promise<string[]> {
  const out: string[] = [];
  for (const r of rows) {
    const bytes = await get(r.hash);
    if (!bytes) continue;
    try {
      const { manifest, files } = readAny(bytes);
      if (manifest.hash !== r.hash) continue;
      out.push(
        `UPDATE versions SET items = ${q(JSON.stringify(itemsOf(manifest, files)))} WHERE name = ${q(r.name)} AND version = ${q(r.version)} AND items IS NULL;`,
      );
    } catch {
      // one that does not read is left without
    }
  }
  return out;
}

const HUB = path.join(import.meta.dirname, '..', 'hub');
const exec = (args: string[]) => {
  const r = spawnSync('pnpm', ['exec', 'wrangler', ...args], {
    cwd: HUB,
    encoding: 'utf8',
    maxBuffer: 64 << 20,
  });
  if (r.status) throw new Error(r.stderr || r.stdout);
  return r.stdout;
};
const d1 = (args: string[]) => exec(['d1', 'execute', 'moga-hub', '--remote', ...args]);

if (import.meta.main) {
  const rows = (
    JSON.parse(d1(['--json', '--command', MISSING_ITEMS])) as {
      results: ItemsRow[];
    }[]
  )[0].results;
  console.log(`${rows.length} versions have no items`);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-items-'));
  const sql = await backfillItems(rows, async (hash) => {
    const file = path.join(tmp, `${hash}.mogapkg`);
    try {
      exec(['r2', 'object', 'get', `moga-hub/blobs/${hash}.mogapkg`, '--remote', '--file', file]);
      return new Uint8Array(fs.readFileSync(file));
    } catch {
      return null;
    }
  });
  fs.rmSync(tmp, { recursive: true, force: true });
  const file = path.join(import.meta.dirname, '..', 'out', 'hub-items.sql');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, sql.join('\n') + '\n');
  console.log(`${sql.length} updates in ${path.relative(process.cwd(), file)}`);
  if (process.argv.includes('--apply') && sql.length) {
    d1(['--file', file, '--yes']);
    console.log('applied');
  }
}
