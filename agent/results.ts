// What a tool's answer costs the model (DP8). Every answer stays in the conversation and is read again on each later
// step of the turn, so it goes in as small as it can say the same thing: JSON without indentation, and a long answer
// cut with a line on how to ask for less. An edit answers with the whole document it saved; the agent made that
// change itself, so it gets what the edit found instead (lint, a reminder) and reads the document again if it must.
export const MAX_RESULT = 12_000;
/** The file tools page by themselves (read's offset and limit, grep's hit cap): theirs go in up to this. */
const FILE_MAX = 30_000;
const FILE = new Set(['read', 'grep', 'find', 'ls', 'bash']);

/** The answer as the model gets it: compact JSON, at most MAX_RESULT characters. */
export function compactResult(tool: string, text: string, max = FILE.has(tool) ? FILE_MAX : MAX_RESULT): string {
  let out = text;
  const t = text.trimStart();
  if (t.startsWith('{') || t.startsWith('[')) {
    try {
      out = JSON.stringify(edited(JSON.parse(text)));
    } catch {
      // not JSON after all: kept as it is
    }
  }
  if (out.length <= max) return out;
  return `${out.slice(0, max)}\n… [${tool}: ${out.length - max} more characters cut; ${FILE.has(tool) ? 'read on from where it stops' : 'ask for less (one element or stretch)'}]`;
}

/** An edit's answer without the document it saved: what lint found and any reminder, which are what the agent needs. */
function edited(v: unknown): unknown {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return v;
  const o = v as Record<string, unknown>;
  if (!Array.isArray(o.elements) || !('lint' in o || 'reminder' in o)) return v;
  const { elements, meta: _meta, version: _version, camera: _camera, ...rest } = o;
  return { saved: `${elements.length} elements (get_composition reads it)`, ...rest };
}
