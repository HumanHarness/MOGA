// Gives the covers published before thumbnails theirs (migration 0015, ops/thumb.ts): every packed cover, chosen cover
// and item cover a card shows gets its 640-pixel WebP. Finds what lacks one, fetches each cover from the Hub's public
// URLs, makes the thumbnail here and sends it as MOGA, through the same routes a publisher's MOGA uses.
//
//   node scripts/hub-thumbs-backfill.ts                lists what lacks a thumbnail (nothing changes on the Hub)
//   node scripts/hub-thumbs-backfill.ts --apply        makes and sends them as MOGA (staff signed in, or MOGA_HUB_TOKEN)
//   node scripts/hub-thumbs-backfill.ts --d1 [--apply] finds them in D1 instead (wrangler, signed in to Cloudflare; it
//                                                      only reads): private packages and older versions too, and the
//                                                      packed covers of a package that shows a chosen one
//
// Without --d1 it reads the public lists (/v1/packages, /v1/items). MOGA_HUB_URL picks another Hub (`pnpm hub:local`).
// Run it again any time: what has a thumbnail is left as it is.
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import type { HubCard } from '../ops/hub.ts';
import { THUMB_WIDTH, thumbFile } from '../ops/thumb-file.ts';

/** One thumbnail to make: the cover's URL, and the Hub path and method that keep it. */
export type Job = { what: string; cover: string; to: string; method: 'PUT' | 'POST' };

type Previews = Record<string, string>;
type Card = Pick<HubCard, 'name' | 'hash' | 'previews' | 'thumbs' | 'cover'>;
type Item = { kind: string; name: string; whole?: boolean; previews?: Previews; thumbs?: Previews; package: Card };

const THEMES = ['light', 'dark'] as const;
/** A chosen cover's key (covers/<package>/<hash>) from its URL, without its type. */
const coverKey = (url: string) => /\/v1\/(covers\/[a-z0-9-]+\/[0-9a-f]{32})\.(png|jpeg|webp)$/.exec(url)?.[1];

/** What a card (as /v1/packages lists it) lacks: its chosen cover's thumbnail, else each packed cover's. */
export function cardJobs(c: Card): Job[] {
  if (c.cover) {
    const key = coverKey(c.previews.light ?? '');
    return key && !c.thumbs ? [{ what: `${c.name} cover`, cover: c.previews.light!, to: `/v1/${key}.${THUMB_WIDTH}.webp`, method: 'PUT' }] : [];
  }
  return THEMES.filter((t) => c.previews[t] && !c.thumbs?.[t]).map((t) => ({
    what: `${c.name} ${t}`,
    cover: c.previews[t]!,
    to: `/v1/previews/${c.hash}/${thumbFile(t)}`,
    method: 'PUT',
  }));
}

/** What an item (as /v1/items lists it) lacks; a whole component package's covers are its package's. */
export function itemJobs(i: Item): Job[] {
  if (!i.previews || (i.whole && i.previews.light === i.package.previews.light)) return [];
  return THEMES.filter((t) => i.previews![t] && !i.thumbs?.[t]).map((t) => ({
    what: `${i.package.name} ${i.kind} ${i.name} ${t}`,
    cover: i.previews![t]!,
    to: new URL(i.previews![t]!).pathname.replace(/\.png$/, `.${THUMB_WIDTH}.webp`),
    method: 'POST',
  }));
}

/** The SELECTs that find what has no thumbnail yet, for --d1. */
export const MISSING = {
  versions: `SELECT name, hash, previews, thumbs, items FROM versions WHERE (previews IS NOT NULL AND previews != '[]') OR items LIKE '%"previews"%'`,
  covers: `SELECT name, cover FROM packages WHERE cover IS NOT NULL AND cover_thumb IS NULL`,
};
export type VersionRow = { name: string; hash: string; previews: string | null; thumbs: string | null; items: string | null };
export type CoverRow = { name: string; cover: string };

/** What D1's rows lack, each cover fetched from the Hub at `base`. */
export function rowJobs(base: string, versions: VersionRow[], covers: CoverRow[]): Job[] {
  const jobs: Job[] = [];
  for (const v of versions) {
    const thumbs = JSON.parse(v.thumbs ?? '{}') as Previews;
    for (const file of JSON.parse(v.previews ?? '[]') as string[]) {
      const t = file.replace(/\.png$/, '');
      if (!thumbs[t])
        jobs.push({ what: `${v.name} ${t}`, cover: `${base}/v1/previews/${v.hash}/${file}`, to: `/v1/previews/${v.hash}/${thumbFile(t)}`, method: 'PUT' });
    }
    for (const it of JSON.parse(v.items ?? '[]') as { kind: string; name: string; previews?: string[]; thumbs?: Previews }[])
      for (const t of it.previews ?? []) {
        if (it.thumbs?.[t]) continue;
        const at = `/v1/items/${v.hash}/${it.kind}/${encodeURIComponent(it.name)}`;
        jobs.push({ what: `${v.name} ${it.kind} ${it.name} ${t}`, cover: `${base}${at}/${t}.png`, to: `${at}/${thumbFile(t)}`, method: 'POST' });
      }
  }
  for (const c of covers) {
    const key = coverKey(`/v1/${c.cover}`);
    if (key) jobs.push({ what: `${c.name} cover`, cover: `${base}/v1/${c.cover}`, to: `/v1/${key}.${THUMB_WIDTH}.webp`, method: 'PUT' });
  }
  return jobs;
}

/** The jobs once each: versions with the same content share their covers. */
export const unique = (jobs: Job[]) => [...new Map(jobs.map((j) => [j.to, j])).values()];

/** Makes and sends each thumbnail: how many the Hub kept. */
export async function apply(jobs: Job[], log: (s: string) => void = console.log): Promise<number> {
  const { sendThumb } = await import('../ops/hub-covers.ts');
  let sent = 0;
  for (const j of jobs) {
    const r = await fetch(j.cover);
    if (!r.ok) {
      log(`  ${j.what}: its cover answered ${r.status}`);
      continue;
    }
    if (await sendThumb(j.to, j.method, new Uint8Array(await r.arrayBuffer()))) sent++;
    else log(`  ${j.what}: not sent (a cover it cannot read, or the Hub refused it)`);
  }
  return sent;
}

/** Every page of a public list. */
async function all<T>(base: string, list: string, key: string): Promise<T[]> {
  const out: T[] = [];
  for (let offset = 0; offset < 100_000; offset += 100) {
    const r = await fetch(`${base}${list}&limit=100&offset=${offset}`);
    if (!r.ok) throw new Error(`${base}${list}: ${r.status}`);
    const page = ((await r.json()) as Record<string, T[]>)[key]!;
    out.push(...page);
    if (page.length < 100) break;
  }
  return out;
}

const HUB = path.join(import.meta.dirname, '..', 'hub');
const rows = <T>(sql: string): T[] => {
  const r = spawnSync('pnpm', ['exec', 'wrangler', 'd1', 'execute', 'moga-hub', '--remote', '--json', '--command', sql], {
    cwd: HUB,
    encoding: 'utf8',
    maxBuffer: 64 << 20,
  });
  if (r.status) throw new Error(r.stderr || r.stdout);
  return (JSON.parse(r.stdout) as { results: T[] }[])[0]!.results;
};

if (import.meta.main) {
  const { actAsMoga, hubUrl } = await import('../ops/hub.ts');
  const base = hubUrl();
  // sent as MOGA: a person who runs the Hub signed in here, or MOGA_HUB_TOKEN (ops/hub-session.ts)
  if (process.argv.includes('--apply')) actAsMoga();
  const jobs = unique(
    process.argv.includes('--d1')
      ? rowJobs(base, rows<VersionRow>(MISSING.versions), rows<CoverRow>(MISSING.covers))
      : [
          ...(await all<Card>(base, '/v1/packages?kind=all&sort=new', 'packages')).flatMap(cardJobs),
          ...(await all<Item>(base, '/v1/items?media=1&sort=new', 'items')).flatMap(itemJobs),
        ],
  );
  console.log(`${jobs.length} covers on ${base} have no thumbnail`);
  for (const j of jobs) console.log(`  ${j.what}`);
  if (process.argv.includes('--apply')) console.log(`${await apply(jobs)} sent`);
}
