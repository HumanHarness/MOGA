// Orchestration (DP8): the person writes to one chat, the orchestrator; each request is split into parts that touch
// different things, and each part is an assignment: a chat of its own, named for what it does and in the mode that fits
// it (lite.ts), all running at once, beside the ones still running. No one picks a mode, and a second request does not
// wait for the first; a follow-up goes on in the chat that did the part it follows. Every change is a commit with its conversation as
// author, so afterwards overlaps() says where two of them set the same field (the later one stands; revert takes back
// either), and nothing is approved first: what landed is in history and can be taken back one change at a time.
import type { Project } from '../ops/project.ts';
import * as history from '../ops/history.ts';
import type { ChatMode } from './lite.ts';

/** What an orchestrator hands one chat: a part of the request, what it is called, and the mode that does it. */
export type Part = { title: string; mode: ChatMode | 'full'; text: string; /** An earlier assignment's chat to go on in. */ to?: string };
/** An assignment as the orchestrator's reply keeps it: the part, the chat doing it, and how that went. */
export type Assignment = Part & { chat: string; status: 'running' | 'done' | 'error'; error?: string };
/** An earlier assignment the planner may hand a follow-up to. */
export type Open = { chat: string; title: string; mode: ChatMode | 'full' };
/** Where the planner asks: an OpenAI-style chat completions endpoint. */
export type PlanApi = { url: string; key: string; model: string; headers?: Record<string, string> };

/** At most this many chats for one request: more parts than this are not independent enough to run apart. */
export const MAX_PARTS = 4;
const MODE_GUIDE = `mode: "cut" for footage, pictures, sound, trims, inserts, subtitles and name straps; "lite" for the project's motion components (title cards, lower thirds, lists, quotes, end cards); "full" for anything else (new looks, shapes, code, research). Pick by what the part touches in the composition: a plain text or picture is cut, a component is lite.`;
const GUIDE = `You hand out a request about a video project to the chats that will do it, so that parts which touch different things are done at once. Reply with JSON only: {"parts": [{"title": "...", "mode": "...", "text": "...", "to": "..."}]}.
Split only where parts touch different elements or different stretches of the film and each makes sense alone; one change, or changes to one element, stay one part. At most ${MAX_PARTS} parts.
title: what the part does, 2 to 6 words, in the request's language.
${MODE_GUIDE}
text: the part as an instruction for the chat that does it, in the request's language, with every detail of the request that bears on it (names, times, words to use).
to: only when the part follows up on one of the earlier assignments listed (the same element or what it just made), that assignment's chat id; leave it out otherwise.`;

/** What a composition is made of, for the planner: its element kinds and how many of each. */
export function makeup(doc: { elements?: { type?: string; elements?: unknown[] }[] }): string {
  const n = new Map<string, number>();
  const walk = (els: { type?: string; elements?: unknown[] }[] = []) =>
    els.forEach((e) => {
      n.set(e.type ?? '?', (n.get(e.type ?? '?') ?? 0) + 1);
      walk(e.elements as typeof els);
    });
  walk(doc.elements);
  return `The composition holds: ${[...n].map(([k, v]) => `${k} ×${v}`).join(', ') || 'nothing yet'}.`;
}

const asMode = (m: unknown): Part['mode'] => (m === 'cut' || m === 'lite' ? m : 'full');

/** The parts of a request as the planner answered them, cleaned: a known mode, a title, words to send, an earlier
 * chat only if it was offered, no more than MAX_PARTS. Empty when the answer holds none. */
export function partsOf(answer: unknown, request: string, open: Open[] = []): Part[] {
  const a = answer as { parts?: unknown; title?: unknown; mode?: unknown };
  // a single part answered without the list (the prototype's shape) is one part
  const raw = Array.isArray(a?.parts) ? a.parts : a && (a.title || a.mode) ? [a] : [];
  const offered = new Set(open.map((o) => o.chat));
  const used = new Set<string>();
  return raw.slice(0, MAX_PARTS).flatMap((x) => {
    const p = x as Record<string, unknown>;
    const text = typeof p.text === 'string' && p.text.trim() ? p.text.trim() : raw.length === 1 ? request : '';
    if (!text) return [];
    const to = typeof p.to === 'string' && offered.has(p.to) && !used.has(p.to) ? p.to : undefined;
    if (to) used.add(to);
    const title = typeof p.title === 'string' && p.title.trim() ? p.title.trim().slice(0, 40) : text.slice(0, 24);
    return [{ title, mode: to ? open.find((o) => o.chat === to)!.mode : asMode(p.mode), text, ...(to ? { to } : {}) }];
  });
}

/** One short model call: the request split into parts, each with a title, a mode and its words (falls back to the
 * whole request as one full part). `open` lists earlier assignments a follow-up can go on in. */
export async function plan(request: string, api: PlanApi, context = '', open: Open[] = [], tries = 2): Promise<Part[]> {
  const earlier = open.length ? `Earlier assignments you may hand a follow-up to:\n${open.map((o) => `- ${o.chat} [${o.mode}] ${o.title}`).join('\n')}` : '';
  const fallback: Part[] = [{ title: request.slice(0, 24), mode: 'full', text: request }];
  const again = () => (tries > 1 ? plan(request, api, context, open, tries - 1) : fallback);
  const r = await fetch(`${api.url.replace(/\/$/, '')}/chat/completions`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${api.key}`, 'x-opencode-session': 'moga-dispatch', ...api.headers },
    body: JSON.stringify({
      model: api.model,
      // a routing choice needs no reasoning: with it, the answer can run out of tokens before it starts
      thinking: { type: 'disabled' },
      messages: [
        { role: 'system', content: GUIDE },
        { role: 'user', content: [context, earlier, `Request: ${request}`].filter(Boolean).join('\n\n') },
      ],
      response_format: { type: 'json_object' },
      max_tokens: 1200,
    }),
  }).catch(() => null);
  if (!r?.ok) return again();
  try {
    const j = (await r.json()) as { choices: { message: { content: string } }[] };
    const parts = partsOf(JSON.parse(j.choices[0]!.message.content), request, open);
    return parts.length ? parts : again();
  } catch {
    return again();
  }
}

export type Overlap = { file: string; path: string; chats: string[]; commits: string[]; now: unknown };

/** Fields that two or more conversations changed since `base`: the later write stands; each commit can be reverted. */
export function overlaps(p: Project, base: string): Overlap[] {
  const all = history.commits(p);
  const from = all.findIndex((c) => c.id === base);
  const touched = new Map<string, { chats: Set<string>; commits: string[]; now: unknown }>();
  for (const c of all.slice(from + 1)) {
    const chat = c.author.by?.chat;
    if (!chat || !c.parent || c.reverts || c.undoes) continue;
    for (const f of history.diff(p, c.parent, c.id).files)
      for (const ch of f.changes) {
        const k = `${f.path}\u0000${ch.path}`;
        const t = touched.get(k) ?? { chats: new Set<string>(), commits: [], now: ch.after };
        t.chats.add(chat);
        t.commits.push(c.id);
        t.now = ch.after;
        touched.set(k, t);
      }
  }
  return [...touched]
    .filter(([, t]) => t.chats.size > 1)
    .map(([k, t]) => {
      const [file, path] = k.split('\u0000') as [string, string];
      return { file, path, chats: [...t.chats], commits: t.commits, now: t.now };
    });
}
