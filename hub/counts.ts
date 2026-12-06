// How the Hub counts use of a package (docs/decisions/hub.md#popularity). A download (a package file from /v1/blobs, a
// shadcn item from /r/) adds to the package's all-time imports and its day in downloads, which the rankings read, once
// per visitor, package and UTC day. A page loading a component's ES module (/m/) is not a download: it counts apart
// (module_loads), every load, and no ranking reads it. Both are counted by the package's tally (tally.ts), which keeps
// the visitors as an HMAC under a daily salt and writes the counts to D1 once a minute.
import { now, type Env } from './base.ts';
import { tally } from './tally.ts';

/** One download of a package by the client at `ip`: counted unless that visitor already downloaded it today. A project
 * seen for the first time (x-moga-project) counts once toward projects, whoever downloads it. */
export async function countDownload(env: Env, name: string, ip: string, project: string | null) {
  await tally(env, { op: 'download', name, ip });
  if (!project || !/^[A-Za-z0-9_-]{8,64}$/.test(project)) return;
  // a project takes a package once in a while, not on every download: D1 keeps them
  const had = await env.DB.prepare(`SELECT 1 FROM imports WHERE name = ? AND project = ?`).bind(name, project).first();
  if (had) return;
  await env.DB.batch([
    env.DB.prepare(`INSERT INTO imports (name, project, created_at) VALUES (?, ?, ?)`).bind(name, project, now()),
    env.DB.prepare(`UPDATE packages SET projects = projects + 1 WHERE name = ?`).bind(name),
  ]);
}

/** One load of a package's component as an ES module (/m/): every load counts, apart from downloads. */
export async function countModuleLoad(env: Env, name: string) {
  await tally(env, { op: 'load', name });
}
