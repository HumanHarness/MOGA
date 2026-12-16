// Agents say where they are as they call operations (docs/decisions/studio.md#presence): a chat's agent, an outside one
// through `moga mcp` (Claude Code, Codex), a `moga` command. Each call starts as looking or editing, at the composition
// and elements it names, and ends as looking; a heartbeat keeps it there between calls. In the process that serves the
// Studio the report is taken at once; another process writes it under out/presence/ for that one to read (ops/presence.ts).
import fs from 'node:fs';
import path from 'node:path';
import { elementsNamed } from '../agent/claims.ts';
import { clientName } from '../core/clients.ts';
import type { Context } from './context.ts';
import { BEAT_MS, reportHere, stamp, writeReport, type Report } from './presence.ts';

/** This process serves the Studio (moga serve, the web version): it holds the participants. */
let host = false;
export const hasPresenceHost = () => host;
export const presenceHost = () => void (host = true);

function chatTitle(ctx: Context, chat: string): string | undefined {
  try {
    const t = (JSON.parse(fs.readFileSync(path.join(ctx.project.dir, 'chats', `${chat}.json`), 'utf8')) as { title?: string }).title;
    return t?.trim() || undefined;
  } catch {
    return undefined;
  }
}

/** Who the caller is, or null for a person in the Studio (a window says that itself, presence_set). */
export function who(ctx: Context): Omit<Report, 'state' | 'where'> | null {
  if (ctx.by) return { id: `chat-${ctx.by.chat}`, kind: 'agent', name: chatTitle(ctx, ctx.by.chat) ?? 'MOGA Agent', chat: ctx.by.chat };
  if (ctx.surface === 'mcp')
    return {
      id: `mcp-${ctx.session ?? process.pid}`,
      kind: 'agent',
      name: ctx.client ? clientName(ctx.client) : 'MCP',
      ...(ctx.client ? { client: ctx.client } : {}),
    };
  if (ctx.surface === 'cli') return { id: `cli-${process.pid}`, kind: 'agent', name: 'moga', client: 'cli' };
  return null;
}

/** What a call names: its composition and the elements in its input. */
export function whereOf(name: string, input: unknown) {
  const i = (input ?? {}) as Record<string, unknown>;
  const composition = typeof i.composition === 'string' ? i.composition : name.endsWith('_composition') && typeof i.name === 'string' ? i.name : undefined;
  const elements = elementsNamed(input);
  // a moment the call names (a look at second t): where its playhead is
  const t = composition && typeof i.t === 'number' && Number.isFinite(i.t) && i.t >= 0 ? i.t : undefined;
  return composition || elements.length
    ? { ...(composition ? { composition } : {}), ...(elements.length ? { elements } : {}), ...(t !== undefined ? { t } : {}) }
    : undefined;
}

/** What each participant of this process said last, by project, so a heartbeat says it again. */
const said = new Map<string, { dir: string; r: Report; stateAt: number }>();
let beat: ReturnType<typeof setInterval> | undefined;

function send(dir: string, r: Report, stateAt = stamp()) {
  if (host) reportHere(dir, r, stateAt);
  else writeReport(dir, r, stateAt);
}

function keep(dir: string, r: Report, stateAt: number) {
  const key = `${dir}\0${r.id}`;
  // the same participant on another project now: it left the one before
  for (const [k, x] of said)
    if (x.r.id === r.id && x.dir !== dir) {
      send(x.dir, { ...x.r, gone: true });
      said.delete(k);
    }
  said.set(key, { dir, r, stateAt });
  if (beat) return;
  beat = setInterval(() => {
    for (const x of said.values()) send(x.dir, x.r, x.stateAt);
  }, BEAT_MS);
  (beat as { unref?: () => void }).unref?.();
  if (!host)
    process.on('exit', () => {
      for (const x of said.values()) writeReport(x.dir, { ...x.r, gone: true });
    });
}

/** The changes each participant has running now, by project: calls may run side by side (an agent's parallel tool
 * calls), and while one of its changes runs it is editing, whatever its other calls do (formal/presence EditShown). */
const changing = new Map<string, number>();

/** A call starts: answers how to say it ended. Nothing for a person in the Studio. */
export function callStarts(ctx: Context, name: string, input: unknown, edits: boolean): () => void {
  const me = who(ctx);
  const dir = ctx.project?.dir;
  if (!me || !dir) return () => {};
  const key = `${dir}\0${me.id}`;
  if (edits) changing.set(key, (changing.get(key) ?? 0) + 1);
  const editing = () => (changing.get(key) ?? 0) > 0;
  const where = whereOf(name, input);
  const r: Report = { ...me, state: editing() ? 'editing' : 'looking', ...(where ? { where } : {}) };
  try {
    const at = stamp();
    send(dir, r, at);
    keep(dir, r, at);
  } catch {
    // where it is shown is a courtesy: a call never fails for it
  }
  return () => {
    if (edits) {
      const n = (changing.get(key) ?? 1) - 1;
      if (n > 0) changing.set(key, n);
      else changing.delete(key);
    }
    const after: Report = { ...r, state: editing() ? 'editing' : 'looking' };
    try {
      const at = stamp();
      send(dir, after, at);
      keep(dir, after, at);
    } catch {}
  };
}
