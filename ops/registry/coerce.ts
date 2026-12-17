// What a model sends as text where a schema wants another type: a list or object as its JSON ("[0.5, 11]"), a number
// ("3.5"), a yes or no ("true"), one item where a list is wanted, a kind said as its plural. Taken as what it says
// when the call does not validate as sent; otherwise the refusal says what type the field wants.
import type { In } from '../operation.ts';

type Prop = { type?: unknown; enum?: unknown[]; items?: Prop; anyOf?: Prop[]; properties?: Record<string, Prop> };
export type Schema = { properties?: Record<string, Prop> };

/** Every JSON type a field's schema takes (its anyOf branches included). */
function types(p?: Prop): Set<string> {
  const out = new Set<string>();
  if (!p) return out;
  for (const t of [p.type].flat()) if (typeof t === 'string') out.add(t);
  for (const v of p.enum ?? []) out.add(typeof v);
  for (const b of p.anyOf ?? []) for (const t of types(b)) out.add(t);
  return out;
}
const NUMBER = /^\s*-?\d+(\.\d+)?\s*$/;
/** A scalar written as text, as the field takes it, or undefined: only where the field takes no text itself. */
function scalar(v: string, p?: Prop): number | boolean | undefined {
  const t = types(p);
  if (t.has('string')) return undefined;
  if ((t.has('number') || t.has('integer')) && NUMBER.test(v)) return Number(v);
  if (t.has('boolean') && /^\s*(true|false)\s*$/.test(v)) return v.trim() === 'true';
  return undefined;
}

/** The input with each field that is a JSON list or object written as a string parsed, a number or yes/no written as
 * text made one, and a lone string where the schema wants a list made a list of one, or null when there is none. */
export function unquoteJson(i: In, schema?: Schema): In | null {
  let changed = false;
  const out: In = { ...i };
  // a word of an enum said as its plural (kind: "compositions" for "composition")
  const word = (x: string, e?: unknown[]) => (e && !e.includes(x) && e.includes(x.replace(/s$/, '')) ? x.replace(/s$/, '') : x);
  for (const [k, v] of Object.entries(i)) {
    const p = schema?.properties?.[k];
    if (typeof v === 'string' && p?.enum && word(v, p.enum) !== v) {
      out[k] = word(v, p.enum);
      changed = true;
      continue;
    }
    if (typeof v === 'string' && scalar(v, p) !== undefined) {
      out[k] = scalar(v, p);
      changed = true;
      continue;
    }
    // one item, or a few with commas, where a list is wanted (kind: "rule" for kind: ["rule"])
    if (typeof v === 'string' && p?.type === 'array' && !/^\s*\[/.test(v)) {
      out[k] = p.items?.enum ? v.split(/\s*,\s*/).map((x) => word(x, p.items!.enum)) : [v];
      changed = true;
      continue;
    }
    if (Array.isArray(v) && p?.items?.enum && v.some((x) => typeof x === 'string' && word(x, p.items!.enum) !== x)) {
      out[k] = v.map((x) => (typeof x === 'string' ? word(x, p.items!.enum) : x));
      changed = true;
      continue;
    }
    // a list of numbers with some written as text
    if (Array.isArray(v) && v.some((x) => typeof x === 'string' && scalar(x, p?.items) !== undefined)) {
      out[k] = v.map((x) => (typeof x === 'string' ? (scalar(x, p?.items) ?? x) : x));
      changed = true;
      continue;
    }
    // objects, alone or in a list, whose own fields came as text ({ from: "4.1" } in ranges): taken the same way, field
    // by field, from the schema of what they are
    const inner = (x: unknown, q?: Prop) => (x && typeof x === 'object' && !Array.isArray(x) && q?.properties ? unquoteJson(x as In, q) : null);
    if (Array.isArray(v) && p?.items?.properties) {
      const items = v.map((x) => inner(x, p.items));
      if (items.some(Boolean)) {
        out[k] = v.map((x, j) => items[j] ?? x);
        changed = true;
      }
      continue;
    }
    if (inner(v, p)) {
      out[k] = inner(v, p);
      changed = true;
      continue;
    }
    if (typeof v !== 'string' || !/^\s*[[{]/.test(v)) continue;
    try {
      const parsed = JSON.parse(v);
      if (parsed && typeof parsed === 'object') {
        out[k] = parsed;
        changed = true;
      }
    } catch {
      // a string that only starts like JSON
    }
  }
  return changed ? out : null;
}

/** For a refusal: each field sent as text where its schema takes none (or a list), with the type to send instead. */
export function typeHint(i: In, schema?: Schema): string {
  const said: string[] = [];
  for (const [k, v] of Object.entries(i)) {
    const t = types(schema?.properties?.[k]);
    if (typeof v !== 'string' || !t.size || (t.has('string') && !/^\s*[[{]/.test(v))) continue;
    const want = [...t]
      .filter((x) => x !== 'string')
      .map((x) => (x === 'array' ? 'a JSON list ([…], not a string)' : x === 'integer' ? 'an integer' : `a ${x}`));
    if (want.length) said.push(`${k} came as the text ${JSON.stringify(v.length > 40 ? v.slice(0, 40) + '…' : v)}: send ${want.join(' or ')}`);
  }
  return said.length ? ` (${said.join('; ')})` : '';
}
