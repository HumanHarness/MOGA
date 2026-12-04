// How the Hub counts use of a package (docs/decisions/hub.md#popularity). A download (a package file from /v1/blobs, a
// shadcn item from /r/) adds to the package's all-time imports and its day in downloads, which the rankings read, once
// per visitor, package and UTC day. A visitor is never kept as their IP: only an HMAC of it under that day's random
// salt, deleted with the salt after 2 days. A page loading a component's ES module (/m/) is not a download: it counts
// apart (module_loads), every load, and no ranking reads it.
import { now, type Env } from './base.ts';
import { dayOf } from './listing.ts';

/** How many UTC days of salts and visitors are kept: today's, and yesterday's for a request that straddles midnight. */
export const VISITOR_DAYS = 2;

/** One download of a package by the client at `ip`: counted unless that visitor already downloaded it today. A project
 * seen for the first time (x-moga-project) counts once toward projects, whoever downloads it. */
export async function countDownload(env: Env, name: string, ip: string, project: string | null) {
  const day = dayOf();
  const visitor = await hmac(await saltOf(env, day), ip);
  const first = await env.DB.prepare(`INSERT INTO download_visitors (day, visitor, name) VALUES (?, ?, ?) ON CONFLICT DO NOTHING RETURNING 1`)
    .bind(day, visitor, name)
    .first();
  if (first)
    await env.DB.batch([
      env.DB.prepare(`UPDATE packages SET imports = imports + 1 WHERE name = ?`).bind(name),
      env.DB.prepare(`INSERT INTO downloads (name, day, count) VALUES (?, ?, 1) ON CONFLICT (name, day) DO UPDATE SET count = count + 1`).bind(name, day),
    ]);
  if (!project || !/^[A-Za-z0-9_-]{8,64}$/.test(project)) return;
  const had = await env.DB.prepare(`SELECT 1 FROM imports WHERE name = ? AND project = ?`).bind(name, project).first();
  if (had) return;
  await env.DB.batch([
    env.DB.prepare(`INSERT INTO imports (name, project, created_at) VALUES (?, ?, ?)`).bind(name, project, now()),
    env.DB.prepare(`UPDATE packages SET projects = projects + 1 WHERE name = ?`).bind(name),
  ]);
}

/** One load of a package's component as an ES module (/m/): every load counts, apart from downloads. */
export async function countModuleLoad(env: Env, name: string) {
  await env.DB.batch([
    env.DB.prepare(`UPDATE packages SET module_loads = module_loads + 1 WHERE name = ?`).bind(name),
    env.DB.prepare(`INSERT INTO module_loads (name, day, count) VALUES (?, ?, 1) ON CONFLICT (name, day) DO UPDATE SET count = count + 1`).bind(name, dayOf()),
  ]);
}

/** The day's salt, made by the first download of the day, which also deletes the salts and visitors of older days. */
async function saltOf(env: Env, day: string): Promise<string> {
  const kept = await env.DB.prepare(`SELECT salt FROM download_salts WHERE day = ?`).bind(day).first<{ salt: string }>();
  if (kept) return kept.salt;
  const salt = [...crypto.getRandomValues(new Uint8Array(32))].map((b) => b.toString(16).padStart(2, '0')).join('');
  const oldest = dayOf(VISITOR_DAYS - 1);
  await env.DB.batch([
    // two first downloads at once: one salt wins, and both read it back
    env.DB.prepare(`INSERT INTO download_salts (day, salt) VALUES (?, ?) ON CONFLICT DO NOTHING`).bind(day, salt),
    env.DB.prepare(`DELETE FROM download_salts WHERE day < ?`).bind(oldest),
    env.DB.prepare(`DELETE FROM download_visitors WHERE day < ?`).bind(oldest),
  ]);
  return (await env.DB.prepare(`SELECT salt FROM download_salts WHERE day = ?`).bind(day).first<{ salt: string }>())!.salt;
}

async function hmac(salt: string, ip: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(salt), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(ip));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
