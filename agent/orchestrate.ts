// Orchestration (experiment): the person writes to one conversation; each request goes to a conversation of its own,
// named for what it does and in the mode that fits it (modes.ts), and runs at once, beside the ones still running. No one
// picks a mode, and a second request does not wait for the first. Every change is a commit with its conversation as
// author, so afterwards overlaps() says where two of them set the same field (the later one stands; revert takes back
// either), and nothing is approved first: what landed is in history and can be taken back one change at a time.
import type { Project } from '../ops/project.ts';
import * as history from '../ops/history.ts';
import type { ChatMode } from './modes.ts';

export type Dispatch = { title: string; mode: ChatMode | 'design' };

const GUIDE = `You route one request about a video project to the conversation that will do it. Reply with JSON only: {"title": "...", "mode": "..."}.
title: what the request does, 2 to 6 words, in the request's language.
mode: "edit" for footage, pictures, sound, trims, inserts, subtitles and name straps; "compose" for the project's motion components (title cards, lower thirds, lists, quotes, end cards); "design" for anything else (new looks, shapes, code, research). Pick by what the request touches in the composition: a plain text or picture is edit, a component is compose.`;

/** What a composition is made of, for dispatch: its element kinds and how many of each. */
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

/** One short model call: a title and a mode for a request (falls back to design with the request as title). */
export async function dispatch(request: string, api: { url: string; key: string; model: string }, context = '', tries = 2): Promise<Dispatch> {
  const r = await fetch(`${api.url}/chat/completions`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${api.key}`, 'x-opencode-session': 'moga-dispatch' },
    body: JSON.stringify({
      model: api.model,
      // a routing choice needs no reasoning: with it, the answer can run out of tokens before it starts
      thinking: { type: 'disabled' },
      messages: [
        { role: 'system', content: GUIDE },
        { role: 'user', content: context ? `${context}\n\nRequest: ${request}` : request },
      ],
      response_format: { type: 'json_object' },
      max_tokens: 200,
    }),
  });
  const fallback: Dispatch = { title: request.slice(0, 24), mode: 'design' };
  if (!r.ok) return tries > 1 ? dispatch(request, api, context, tries - 1) : fallback;
  try {
    const j = (await r.json()) as { choices: { message: { content: string } }[] };
    const d = JSON.parse(j.choices[0]!.message.content) as Partial<Dispatch>;
    return { title: d.title || fallback.title, mode: d.mode === 'edit' || d.mode === 'compose' ? d.mode : 'design' };
  } catch {
    return tries > 1 ? dispatch(request, api, context, tries - 1) : fallback;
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
