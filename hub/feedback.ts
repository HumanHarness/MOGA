// Feedback people chose to share with the MOGA team (FR12, ops/registry/feedback-share.ts), kept in R2 under a key the
// app picks at random for each piece of feedback, so a link to it is as private as the key. No account: anyone running
// MOGA may share. A key's files are written once (a retry of the same upload is fine) and never listed.
//
//   PUT /v1/feedback/<key>/screenshot.png   the frame it was given on, what was framed boxed (a PNG, up to 4 MB)
//   PUT /v1/feedback/<key>/report.json      the feedback as given and the conversation before it (up to 1 MB)
//   GET /v1/feedback/<key>/screenshot.png   anyone with the link (PostHog shows it beside the feedback_shared event)
//   GET /v1/feedback/<key>/report.json      the MOGA team only (HUB_ADMIN_TOKEN)
import { cors, fail, governs, imageType, json, type Env } from './base.ts';
import { whoIs } from './who.ts';

const KEY = /^[a-f0-9]{32}$/;
const FILES: Record<string, { type: string; max: number }> = {
  'screenshot.png': { type: 'image/png', max: 4 * 1024 * 1024 },
  'report.json': { type: 'application/json', max: 1024 * 1024 },
};

/** The answer to a /v1/feedback/… request, or null for any other path. */
export async function feedbackRoute(req: Request, env: Env, u: URL): Promise<Response | null> {
  if (!u.pathname.startsWith('/v1/feedback/')) return null;
  const [key, file, ...more] = u.pathname.slice('/v1/feedback/'.length).split('/');
  const f = FILES[file ?? ''];
  if (!KEY.test(key ?? '') || !f || more.length) return fail(404, 'not found');
  const at = `feedback/${key}/${file}`;
  if (req.method === 'PUT') {
    const b = new Uint8Array(await req.arrayBuffer());
    if (!b.length || b.length > f.max) return fail(413, `${file} is empty or over ${f.max} bytes`);
    if (file === 'screenshot.png' && imageType(b) !== 'png') return fail(400, 'not a PNG');
    if (file === 'report.json') {
      try {
        const r = JSON.parse(new TextDecoder().decode(b)) as { kind?: string };
        if (r.kind !== 'moga-feedback-share') throw new Error();
      } catch {
        return fail(400, 'not a MOGA feedback report');
      }
    }
    const was = env.BLOBS.head ? await env.BLOBS.head(at) : await env.BLOBS.get(at);
    if (was) return json({ key, file }, 200, 'no-store');
    await env.BLOBS.put(at, b, { httpMetadata: { contentType: f.type } });
    return json({ key, file }, 201, 'no-store');
  }
  if (req.method !== 'GET') return fail(405, 'method not allowed');
  if (file === 'report.json' && !governs(await whoIs(req, env))) return fail(404, 'not found');
  const o = await env.BLOBS.get(at);
  if (!o) return fail(404, 'not found');
  return new Response(o.body ?? new Uint8Array(await o.arrayBuffer()), {
    headers: { 'content-type': f.type, 'cache-control': file === 'report.json' ? 'no-store' : 'private, max-age=31536000, immutable', ...cors },
  });
}
