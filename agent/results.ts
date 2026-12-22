// What a tool's answer costs the model (DP8). Every answer stays in the conversation and is read again on each later
// step of the turn, so it goes in as small as it can say the same thing: JSON without indentation, and a long answer
// cut with a line on how to ask for less. An edit answers with the whole document it saved; the agent made that
// change itself, so it gets what the edit found instead (lint, a reminder) and reads the document again if it must.
import type { KeptResult } from './turn.ts';
export const MAX_RESULT = 12_000;
/** The file tools page by themselves (read's offset and limit, grep's hit cap): theirs go in up to this. */
export const FILE_MAX = 30_000;
const FILE = new Set(['read', 'grep', 'find', 'ls', 'bash']);

/** The answer as the model gets it: compact JSON, at most MAX_RESULT characters. */
export function compactResult(tool: string, text: string, max = FILE.has(tool) ? FILE_MAX : MAX_RESULT): string {
  let out = text;
  let json = false;
  const t = text.trimStart();
  if (t.startsWith('{') || t.startsWith('[')) {
    try {
      out = JSON.stringify(edited(JSON.parse(text)));
      json = true;
    } catch {
      // not JSON after all: kept as it is
    }
  }
  if (out.length <= max) return out;
  if (json) {
    const notice = { truncated: true, tool, characters: out.length, hint: FILE.has(tool) ? 'Read a smaller range' : 'Narrow the query or request one item' };
    const short = JSON.stringify(notice);
    if (short.length > max) return '{"truncated":true}';
    let lo = 0,
      hi = max;
    while (lo < hi) {
      const n = Math.ceil((lo + hi) / 2);
      if (JSON.stringify({ ...notice, preview: out.slice(0, n) }).length <= max) lo = n;
      else hi = n - 1;
    }
    return lo ? JSON.stringify({ ...notice, preview: out.slice(0, lo) }) : short;
  }
  return `${out.slice(0, max)}\n… [${tool}: ${out.length - max} more characters cut; ${FILE.has(tool) ? 'read on from where it stops' : 'ask for less (one element or stretch)'}]`;
}

/** An edit's answer without the document it saved: what lint found and any reminder, which are what the agent needs. */
function edited(v: unknown): unknown {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return v;
  const o = v as Record<string, unknown>;
  if (!Array.isArray(o.elements) || !('lint' in o || 'reminder' in o)) return v;
  const { elements, meta: _meta, version: _version, camera: _camera, ...rest } = o;
  return { saved: `${elements.length} elements (read its file)`, ...rest };
}

/** A reply said with the edit that finishes the request (toolset.ts REPLY) is written before that edit has made its
 * version, so it cites it as <mention kind="commit" id="this"/>: here that becomes the version the answer names (a run
 * of them, first..last, when it made several), or goes when it made none. */
export function citeMade(said: string, answer: string): string {
  const THIS = /<mention\s+kind="commit"\s+id="this"\s*\/>/g;
  if (!THIS.test(said)) return said;
  const made: string[] = [];
  // an answer names its last version (commit) and, when it made several, all of them after it (commits): mcp/compact.ts
  for (const m of answer.matchAll(/"commit":"([^"]+)"(?:,"commits":(\[[^\]]*\]))?/g))
    for (const id of m[2] ? (JSON.parse(m[2]) as unknown[]) : [m[1]]) if (typeof id === 'string' && !made.includes(id)) made.push(id);
  const id = made.length > 1 ? `${made[0]}..${made.at(-1)}` : made[0];
  return said.replace(THIS, id ? `<mention kind="commit" id="${id}"/>` : '').replace(/[ \t]+$/gm, '');
}

/** What of a call's answer a reply keeps with the call (turn.ts KeptResult): a comparison link's pinned versions, which
 * its input may leave to the server (a composition's saved version, a branch's head), so the Studio reopens exactly
 * those. Every other answer is the model's alone. */
export function keptResult(name: string, ok: boolean, text: string): KeptResult | undefined {
  if (!ok || name.replace(/^mcp__moga__/, '') !== 'link') return undefined;
  try {
    const compare = (JSON.parse(text) as { compare?: unknown }).compare;
    return Array.isArray(compare) ? { compare } : undefined;
  } catch {
    return undefined;
  }
}
