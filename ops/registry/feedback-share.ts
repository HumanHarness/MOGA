// Part of the operation registry (DP6). Sharing a piece of feedback with the MOGA team (FR12), when the person said yes to the question their first feedback
// brings (Settings › Diagnostics changes it): a good or bad mark, or a comment, with what they chose to add. The
// conversation before it (the agent's last turns in that composition, up to the moment the feedback was given) and the
// frame it was given on, with what they framed boxed. Kept as one zip per piece of feedback under out/feedback/shared/,
// then put on MOGA Hub's R2 in the background (hub/feedback.ts: the frame first, then the report), and counted as a
// `feedback_shared` event under the feedback's id with the link to its frame (sizes and yes/no only, never the words).
import { tsxWhere } from '../tsx-where.ts';
import fs from 'node:fs';
import path from 'node:path';
import { zipSync } from 'fflate';
import { PNG } from 'pngjs';
import { feedbackShared, sharing, type Share } from '../analytics.ts';
import { hubUrl } from '../hub.ts';
import type { Context } from '../context.ts';
import { Library, type Example, type Region } from '../library.ts';
import type { Chat, Message } from '../../agent/chat.ts';
import { mogaAgent } from '../user-agent.ts';

/** How many of the conversation's messages before the feedback go with it, and how long a tool call's input may be. */
const MESSAGES = 30;
const INPUT_MAX = 2000;

/** The conversation a piece of feedback came after: of the chats on its composition (any, without one), the one that
 * spoke last before it, cut to the messages up to that moment. */
export function sessionBefore(chats: Chat[], e: Pick<Example, 'composition' | 'createdAt'>) {
  const before = (m: Message) => m.at <= e.createdAt;
  const on = chats.filter((c) => !e.composition || !c.composition || c.composition === e.composition);
  const last = (c: Chat) => c.messages.filter(before).at(-1)?.at ?? '';
  const c = on.filter((x) => last(x)).sort((a, b) => (last(a) < last(b) ? 1 : -1))[0];
  if (!c) return null;
  const messages = c.messages
    .filter(before)
    .slice(-MESSAGES)
    .map((m) => ({
      role: m.role,
      at: m.at,
      text: m.text,
      ...(m.model ? { model: m.model } : {}),
      ...(m.tools?.length
        ? {
            tools: m.tools.map((t) => ({
              name: t.name,
              ...(t.ok !== undefined ? { ok: t.ok } : {}),
              input: JSON.stringify(t.input ?? {}).slice(0, INPUT_MAX),
            })),
          }
        : {}),
      ...(m.error ? { error: m.error } : {}),
    }));
  return { chat: c.id, title: c.title, engine: c.engine, ...(c.model ? { model: c.model } : {}), ...(c.provider ? { provider: c.provider } : {}), messages };
}

/** A PNG with the framed region boxed, as the Studio draws a selection: 4 px, MOGA's accent. */
export function boxed(png: Buffer, r?: Region): Buffer {
  if (!r) return png;
  const img = PNG.sync.read(png);
  const [x0, y0] = [Math.max(0, Math.round(r.x)), Math.max(0, Math.round(r.y))];
  const [x1, y1] = [Math.min(img.width - 1, Math.round(r.x + r.w)), Math.min(img.height - 1, Math.round(r.y + r.h))];
  const T = 4;
  for (let y = y0; y <= y1; y++)
    for (let x = x0; x <= x1; x++) {
      if (x - x0 >= T && x1 - x >= T && y - y0 >= T && y1 - y >= T) continue;
      const k = (y * img.width + x) * 4;
      [img.data[k], img.data[k + 1], img.data[k + 2], img.data[k + 3]] = [0x67, 0x50, 0xa4, 255];
    }
  return PNG.sync.write(img);
}

/** The frame the feedback was given on: the one kept with it, else rendered now (a comment keeps none). */
async function frameOf(ctx: Context, e: Example): Promise<Buffer | null> {
  if (e.still && fs.existsSync(path.join(ctx.project.dir, e.still))) return fs.readFileSync(path.join(ctx.project.dir, e.still));
  if (!e.composition) return null;
  const tg = { composition: e.composition };
  const film = tsxWhere(ctx.project, e.composition);
  if (!film) return null;
  const t = e.t ?? (e.from !== undefined ? (e.from + (e.to ?? e.from)) / 2 : 0);
  const [f] = await ctx.renderer.stills(tg, [Math.min(Math.round(film.duration * film.fps) - 1, Math.max(0, Math.round(t * film.fps)))], {
    outDir: path.join(ctx.outDir, 'tmp', 'shared'),
  });
  return f ? fs.readFileSync(f.file) : null;
}

/**
 * Packs one piece of feedback with what the person chose to share (`with`, else their setting) and keeps it under
 * out/feedback/shared/<id>.zip: report.json (the feedback as it was given, the conversation before it) and
 * screenshot.png. Nothing when sharing is off. Counted as `feedback_shared`.
 */
export async function shareFeedback(ctx: Context, id: string, opts: Partial<Share> = {}) {
  const on = sharing();
  if (!on) return null;
  const want = { session: opts.session ?? on.session, screenshot: opts.screenshot ?? on.screenshot };
  const e = new Library(ctx.project).example(id);
  const { snapshot, ...feedback } = e;
  const session = want.session
    ? sessionBefore(
        ctx.chats.list().map((c) => ctx.chats.get(c.id)),
        e,
      )
    : null;
  const frame = want.screenshot ? await frameOf(ctx, e).catch(() => null) : null;
  const report = {
    format: 1,
    kind: 'moga-feedback-share',
    project: ctx.project.name,
    feedback,
    ...(snapshot !== undefined ? { judged: snapshot } : {}),
    ...(session ? { session } : {}),
    ...(frame ? { screenshot: { file: 'screenshot.png', ...(e.region ? { region: e.region } : {}) } } : {}),
  };
  const files: Record<string, Uint8Array> = { 'report.json': new TextEncoder().encode(JSON.stringify(report, null, 2)) };
  if (frame) files['screenshot.png'] = boxed(frame, e.region);
  const bytes = zipSync(files, { level: 6, mtime: new Date(1980, 0, 2) });
  const file = path.join(ctx.outDir, 'feedback', 'shared', `${id}.zip`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, bytes);
  const counted = {
    feedback_id: id,
    kind: e.verdict ? 'mark' : 'comment',
    verdict: e.verdict ?? 'none',
    session: !!session,
    messages: session?.messages.length ?? 0,
    screenshot: !!frame,
    framed: !!e.region,
    bytes: bytes.length,
  };
  // to MOGA Hub in the background: the person is never kept waiting, and a failed upload is tried again a few times
  // before the piece stays only on this computer
  void upload(files).then((u) =>
    feedbackShared({ ...counted, stored: u ? 'hub' : 'local', ...(u ? { report_key: u.key, tries: u.tries } : {}) }, u?.screenshot),
  );
  return { path: file, bytes: bytes.length, session: session?.messages.length ?? 0, screenshot: !!frame };
}

/** How long to wait before each try of an upload: at once, then after 2, 10 and 30 seconds. */
export const TRIES = [0, 2_000, 10_000, 30_000];

/**
 * Puts a shared piece's files on MOGA Hub under a new random key (hub/feedback.ts): the frame first, so the report
 * that names it never points at nothing. Each file is tried TRIES times; null when one never got there.
 */
export async function upload(files: Record<string, Uint8Array>, o: { hub?: string; wait?: (ms: number) => Promise<void> } = {}) {
  const hub = o.hub ?? hubUrl();
  const wait = o.wait ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const key = Array.from(crypto.getRandomValues(new Uint8Array(16)), (x) => x.toString(16).padStart(2, '0')).join('');
  let tries = 0;
  for (const name of ['screenshot.png', 'report.json'].filter((n) => files[n])) {
    let done = false;
    for (const ms of TRIES) {
      if (ms) await wait(ms);
      tries++;
      try {
        const r = await fetch(`${hub}/v1/feedback/${key}/${name}`, {
          method: 'PUT',
          headers: mogaAgent(),
          body: files[name] as Uint8Array<ArrayBuffer>,
        });
        // a refusal (not a PNG, too big) is not tried again
        if (r.ok) done = true;
        else if (r.status < 500 && r.status !== 429) return null;
      } catch {
        /* offline or the hub failed: tried again */
      }
      if (done) break;
    }
    if (!done) return null;
  }
  return { key, tries, ...(files['screenshot.png'] ? { screenshot: `${hub}/v1/feedback/${key}/screenshot.png` } : {}) };
}
