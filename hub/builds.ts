// The Hub compiles package sources without running them. Keep partial results in bundle order.
import { buildComponent, type Builder } from '../ops/component-build.ts';
import { componentFolders, readAny } from '../ops/package-format.ts';
import { cors, fail, type Env } from './base.ts';
import { STAGE_FORMAT, stageOf } from './stage.ts';
import { BUILD_FORMAT, readBuilds, type ComponentBuild, type PackageBuilds } from '../core/component-builds.ts';
import type { ComponentSchema } from '../core/types.ts';

export async function buildsOf(bytes: Uint8Array, es: Builder): Promise<PackageBuilds> {
  const { manifest: m, files } = readAny(bytes);
  const folders = componentFolders(m);
  const text = new TextDecoder();
  const items: ComponentBuild[] = [];
  for (const [tag, prefix] of folders) {
    const own: Record<string, string> = {};
    for (const [rel, b] of Object.entries(files)) if (rel.startsWith(prefix)) own[rel.slice(prefix.length)] = text.decode(b);
    let schema: ComponentSchema;
    try {
      schema = JSON.parse(own['schema.json']);
      if (!schema?.properties || typeof schema.properties !== 'object') throw new Error('no properties');
    } catch {
      items.push({ tag, error: 'its schema.json does not read' });
      continue;
    }
    try {
      const code = await buildComponent(es, own);
      items.push({ tag, schema, code });
    } catch (e) {
      items.push({ tag, schema, error: `does not build: ${(e as { errors?: { text: string }[] }).errors?.[0]?.text ?? (e as Error).message}` });
    }
  }
  return { format: BUILD_FORMAT, name: m.name, version: m.version, hash: m.hash, items };
}

// Check availability before either cache. One build serves both contracts.
export async function componentResponse(env: Env, hash: string, legacy: boolean): Promise<Response> {
  if (!/^sha256-[0-9a-f]{64}$/.test(hash)) return fail(400, 'not a package hash');
  const v = await env.DB.prepare(
    `SELECT v.state, p.listed FROM versions v JOIN packages p ON p.name = v.name WHERE v.hash = ? ORDER BY v.state = 'listed' DESC LIMIT 1`,
  )
    .bind(hash)
    .first();
  if (!v) return fail(404, 'no such package');
  if ((v.state !== 'listed' && v.state !== 'pending') || !v.listed) return fail(410, 'taken down');
  const headers = { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'public, max-age=3600', ...cors };
  if (legacy) {
    // Honor previously rendered responses without writing any new stage objects.
    const old = await env.BLOBS.get(`stage/${STAGE_FORMAT}/${hash}.json`);
    if (old) return new Response(await old.arrayBuffer(), { headers });
  }
  const key = `builds/${BUILD_FORMAT}/${hash}.json`;
  const kept = await env.BLOBS.get(key);
  if (kept && !legacy) return new Response(await kept.arrayBuffer(), { headers });
  let builds: PackageBuilds;
  if (kept) builds = readBuilds(JSON.parse(new TextDecoder().decode(await kept.arrayBuffer())), hash);
  else {
    if (!env.BUILD) return fail(503, 'this hub has no esbuild to build previews with');
    const o = await env.BLOBS.get(`blobs/${hash}.mogapkg`);
    if (!o) return fail(404, 'no such package');
    builds = await buildsOf(new Uint8Array(await o.arrayBuffer()), env.BUILD);
    if (builds.hash !== hash) return fail(500, 'package hash mismatch');
    const body = new TextEncoder().encode(JSON.stringify(builds));
    await env.BLOBS.put(key, body, { httpMetadata: { contentType: 'application/json' } });
    if (!legacy) return new Response(body, { headers });
  }
  return new Response(JSON.stringify(stageOf(builds)), { headers });
}
