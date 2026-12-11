// A room keeping what it holds as its project's first save (docs/decisions/sync.md#create): a project its maker made and
// never saved, whose room got documents (an agent on the Hub's MCP server editing before its save came in), is saved
// from them a day after it was made, so the person's work is kept and the project opens. Its documents go up as chunks;
// its media are named by the chunks the room already points at, and a media file whose chunks are not on the Hub stays
// out.
import type { Env } from './base.ts';
import type { Kept, ProjectMeta } from './room-meta.ts';
import { chunkSizes, claimChunk, landChunk } from './ledger.ts';
import { formatFile, isBytes, type Files } from '../core/sync-patch.ts';

type Bytes = { $bytes: { size: number; sha256: string; chunks: string[] } };
type Entry = { size: number; sha256: string; chunks: string[] };

const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
const snapId = () => 'sn' + [...crypto.getRandomValues(new Uint8Array(20))].map((b) => 'abcdefghijklmnopqrstuvwxyz234567'.charAt(b & 31)).join('');

/** The room's files as a save of project m, its manifest in R2; null when the room holds no document. */
export async function keepRoom(env: Env, m: ProjectMeta, files: Files): Promise<Kept | null> {
  const docs = Object.entries(files).filter(([, v]) => !isBytes(v));
  if (!docs.length) return null;
  const t = new Date().toISOString();
  const entries: Record<string, Entry> = {};
  const sizes = new Map<string, number>();
  for (const [rel, v] of docs) {
    const bytes = new TextEncoder().encode(formatFile(rel, v));
    const sha = `sha256-${hex(await crypto.subtle.digest('SHA-256', bytes))}`;
    if (bytes.length) {
      // as projects.ts putChunk sends one: claimed, written, then its size kept; while the sweep is taking it, the room's
      // alarm tries again (thrown)
      const busy = new Error(`the sweep is taking ${sha}; kept on the next alarm`);
      if (!(await claimChunk(env, sha))) throw busy;
      await env.BLOBS.put(`chunks/${sha.slice(7)}`, bytes, { httpMetadata: { contentType: 'application/octet-stream' } });
      if (!(await landChunk(env, sha, bytes.length))) throw busy;
      sizes.set(sha, bytes.length);
    }
    entries[rel] = { size: bytes.length, sha256: sha, chunks: bytes.length ? [sha] : [] };
  }
  const media = Object.entries(files).filter(([, v]) => isBytes(v)) as [string, Bytes][];
  const have = await chunkSizes(env, [...new Set(media.flatMap(([, v]) => v.$bytes.chunks))]);
  for (const [rel, { $bytes: b }] of media) {
    if (!b.chunks.every((c) => have.has(c))) continue;
    entries[rel] = { size: b.size, sha256: b.sha256, chunks: b.chunks };
    for (const c of b.chunks) sizes.set(c, have.get(c)!);
  }
  const manifest = { format: 1, name: m.name, files: entries };
  const id = snapId();
  await env.BLOBS.put(`snapshots/${id}.json`, new TextEncoder().encode(JSON.stringify(manifest)), { httpMetadata: { contentType: 'application/json' } });
  const size = Object.values(entries).reduce((n, f) => n + f.size, 0);
  return {
    snap: { id, size, files: Object.keys(entries).length, public: false, created: t },
    items: [...sizes].map(([hash, n]) => ({ hash, size: n })),
  };
}
