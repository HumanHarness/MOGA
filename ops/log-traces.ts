// The agent conversations a log export carries (DP11): for each conversation its steps belong to, what the model was
// sent and what it answered, request by request (chats/<id>.context: the system prompt, every message, each tool call
// with its answer), and the conversation as the chat shows it. With it, a report of "the agent listed files in an empty
// project" shows what the agent was told and why it did that, not only that it did.
import fs from 'node:fs';
import path from 'node:path';
import type { Entry } from '../core/log.ts';

/** How many conversations an export carries, newest first. */
const MAX_CHATS = 5;
/** A tool answer or message longer than this is cut, so a long render report does not swamp the file. */
const MAX_TEXT = 8000;
const ID = /^c[a-z0-9]{4,24}$/;

type Said = { role: string; content?: unknown; tool_calls?: unknown; [k: string]: unknown };
export type Trace = {
  id: string;
  title?: string;
  engine?: string;
  model?: string;
  provider?: string;
  /** The conversation as the chat shows it: each message, the tools each reply called, its usage and error. */
  messages: unknown[];
  /** What the model read, request by request: the functions it had (by name) and every message, tool answers included.
   * Only for the conversations MOGA runs itself (api, deepseek, the web version); Claude Code and Codex keep their own. */
  model_context?: { tokens?: number; functions: string[]; messages: Said[] };
};

const cut = (v: unknown): unknown => (typeof v === 'string' && v.length > MAX_TEXT ? `${v.slice(0, MAX_TEXT)}… (${v.length - MAX_TEXT} more characters)` : v);

function read<T>(f: string): T | undefined {
  try {
    return JSON.parse(fs.readFileSync(f, 'utf8')) as T;
  } catch {
    return undefined;
  }
}

/** One conversation of a project as an export carries it; undefined when it is not there. */
export function traceOf(projectDir: string, id: string): Trace | undefined {
  if (!ID.test(id)) return undefined;
  const file = path.join(projectDir, 'chats', `${id}.json`);
  const c = read<{ title?: string; engine?: string; model?: string; provider?: string; messages?: Record<string, unknown>[] }>(file);
  if (!c) return undefined;
  const x = read<{ tokens?: number; transcript?: { tools?: { name?: string; function?: { name?: string } }[]; messages?: Said[] } }>(
    file.replace(/\.json$/, '.context'),
  );
  return {
    id,
    ...(c.title ? { title: c.title } : {}),
    ...(c.engine ? { engine: c.engine } : {}),
    ...(c.model ? { model: c.model } : {}),
    ...(c.provider ? { provider: c.provider } : {}),
    messages: (c.messages ?? []).map((m) => ({ ...m, text: cut(m.text) })),
    ...(x?.transcript
      ? {
          model_context: {
            tokens: x.tokens,
            functions: (x.transcript.tools ?? []).map((t) => t.function?.name ?? t.name ?? '?'),
            messages: (x.transcript.messages ?? []).map((m) => ({ ...m, content: cut(m.content) })),
          },
        }
      : {}),
  };
}

/** The conversations some log entries belong to (the latest MAX_CHATS), each as traceOf reads it; a chat named
 * outright comes first. */
export function tracesOf(projectDir: string, entries: Entry[], chat?: string): Trace[] {
  const ids = [
    ...new Set([
      ...(chat ? [chat] : []),
      ...entries
        .map((e) => e.chat)
        .filter((c): c is string => !!c)
        .reverse(),
    ]),
  ];
  return ids
    .map((id) => traceOf(projectDir, id))
    .filter((t): t is Trace => !!t)
    .slice(0, MAX_CHATS);
}
