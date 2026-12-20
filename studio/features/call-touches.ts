// The elements a tool call touched, for the chips under its row in the conversation: what it read, added, edited or
// removed, each in the composition it is in. Read from the arguments that say it (an element named, a JSON Patch path,
// the id given to a new one), then made sure by the reply's change list (ops/review.ts units: what the files hold now
// against before the reply), which also gives the elements a call that rewrote a whole composition, or edited by a
// script, changed without naming them. Nothing here reaches the model: the chips are the Studio's own reading.
// What it reads of a call and of the change list's units (api.ts ToolCall, Unit): kept here so the tests run it in Node.
import type { ComparisonSource } from '../../core/history.ts';

/** result: what of its answer the reply kept (agent/results.ts keptResult), a comparison link's pinned versions. */
export type ToolCall = { name: string; input?: unknown; ok?: boolean; result?: unknown };
export type Unit = { kind: string; composition?: string; layer?: string; status: 'added' | 'removed' | 'changed' };

export type TouchKind = 'read' | 'added' | 'edited' | 'removed';
export type Touch = { composition: string; id: string; kind: TouchKind };

type In = Record<string, unknown>;
const str = (v: unknown) => (typeof v === 'string' && v ? v : '');
const rec = (v: unknown): In => (v && typeof v === 'object' && !Array.isArray(v) ? (v as In) : {});
/** Ids from a list of ids or of items that name one under `key` (an id list of lists: elements moved as one). */
const ids = (xs: unknown, ...keys: string[]): string[] =>
  Array.isArray(xs)
    ? xs.flatMap((x) => (Array.isArray(x) ? ids(x, ...keys) : typeof x === 'string' ? [x] : [keys.map((k) => str(rec(x)[k])).find(Boolean) ?? '']))
    : [];
/** The composition's own camera and settings are not elements a chip can pick. */
const isElement = (id: string) => !!id && !id.includes('@') && id !== 'meta';

/** The MCP prefix off a tool's name. */
const opName = (name: string) => name.replace(/^mcp__moga__/, '');

/** Operations that only look: the elements they name were read. */
const READS = new Set(['look', 'get_composition', 'element_params', 'preview', 'render', 'still', 'motion', 'mark_example', 'add_note']);
/** Operations that change the elements they name. */
const EDITS = new Set([
  'set_props',
  'set_motion',
  'set_keyframe',
  'set_param',
  'stagger_layers',
  'move_element',
  'edit_elements',
  'set_parent',
  'set_speed',
  'freeze_frame',
]);
/** Operations that add the element their id names. */
const ADDS = new Set(['add_code', 'add_sound', 'add_adjustment', 'nest_composition', 'add_camera', 'add_null']);
/** Operations that may change elements they do not name (a whole composition written, a script run, an element added
 * without an id given): what changed in their composition that no other call of the reply names is theirs. */
const WHOLE = new Set(
  'put_composition patch_composition edit_elements new_composition add_code add_sound add_captions add_adjustment nest_composition paste_elements add_camera add_null move_camera look_at'.split(
    ' ',
  ),
);
/** Of those, the ones that changed something only by what they name, once they name anything. */
const NAMING = new Set(['edit_elements', 'patch_composition']);

/** The calls a call made: run { calls } (or one run { name, input }) is the calls it ran. */
export function callsOf(c: ToolCall): ToolCall[] {
  if (opName(c.name) !== 'run') return [c];
  const i = rec(c.input);
  if (Array.isArray(i.calls)) return i.calls.map((x) => ({ name: str(rec(x).name), input: rec(x).input ?? {}, ok: rec(x).ok === false ? false : c.ok }));
  // one operation run by name: the answer is its own
  return i.name ? [{ name: str(i.name), input: i.input ?? {}, ok: c.ok, ...(c.result === undefined ? {} : { result: c.result }) }] : [];
}

/** A chip replays a successful reference in this project, never the execution of the tool. */
export function placesOf(tools: ToolCall[]) {
  const out: { composition: string; element?: string; attr?: string; diff?: { from?: string; to: string }; t?: number }[] = [];
  for (const c of tools.flatMap(callsOf)) {
    const name = opName(c.name);
    if (c.ok !== true || !['link', 'show_in_studio'].includes(name)) continue;
    const i = rec(c.input),
      composition = str(i.composition),
      element = str(i.element),
      attr = str(i.attr),
      t = i.t;
    if (!composition || i.compare || i.guide || i.reference || i.asset || (t !== undefined && (typeof t !== 'number' || !Number.isFinite(t) || t < 0)))
      continue;
    const pair = str(i.diff).split('..');
    if (i.diff && (pair.length > 2 || !pair.every((p) => /^[\w-]{1,64}$/.test(p)))) continue;
    if (!element && !i.diff && name !== 'link') continue;
    out.push({
      composition,
      ...(element ? { element, attr: attr || undefined } : {}),
      ...(i.diff ? { diff: { from: pair.length === 2 ? pair[0] : undefined, to: pair.at(-1)! } } : {}),
      ...(t === undefined ? {} : { t }),
    });
  }
  return out;
}

/** Only pinned sources can be reopened: omitted versions and "now" would show different work later. A reply keeps
 * tool inputs and, of a comparison link, the versions its answer pinned (the input may leave them to the server: a
 * saved composition's version, a branch's head), which are preferred. A failed batch may have stopped early. */
export function comparisonsOf(tools: ToolCall[]) {
  const out: { compare: ComparisonSource[]; t?: number }[] = [];
  for (const c of tools.flatMap(callsOf)) {
    if (c.ok !== true || !['link', 'show_in_studio'].includes(opName(c.name))) continue;
    const input = rec(c.input);
    const { t } = input;
    const answered = rec(c.result).compare;
    const compare = Array.isArray(answered) ? answered : input.compare;
    if (['composition', 'asset', 'guide', 'element', 'task', 'auto'].some((key) => key in input)) continue;
    if (!Array.isArray(compare) || compare.length < 2 || compare.length > 4) continue;
    if (t !== undefined && (typeof t !== 'number' || !Number.isFinite(t) || t < 0)) continue;
    const sources: ComparisonSource[] = [];
    for (const source of compare) {
      const item = rec(source);
      const composition = str(item.composition);
      const version = str(item.version);
      const title = str(item.title);
      if (!composition.trim() || !version || version !== version.trim() || version === 'now' || (item.title !== undefined && !title.trim())) break;
      const branch = str(item.branch);
      if (item.branch !== undefined && (!branch || branch !== branch.trim() || [...branch].length > 120)) break;
      if (sources.some((s) => s.composition === composition && s.version === version && s.branch === item.branch)) break;
      sources.push({ composition, version, ...(branch ? { branch } : {}), ...(title ? { title } : {}) });
    }
    if (sources.length === compare.length) out.push({ compare: sources, ...(t === undefined ? {} : { t }) });
  }
  return out;
}

/** The composition a call works on. */
const compositionOf = (name: string, i: In) => str(i.composition) || (name.endsWith('composition') ? str(i.name) : '');

/** The elements a call names in its arguments, as it names them (an id, or the name an element was given). */
function named(c: ToolCall): Touch[] {
  const name = opName(c.name);
  const i = rec(c.input);
  const comp = compositionOf(name, i);
  const out: Touch[] = [];
  const add = (id: string, kind: TouchKind, composition = comp) => {
    if (composition && isElement(id) && !out.some((t) => t.id === id && t.composition === composition)) out.push({ composition, id, kind });
  };
  if (name === 'camera_rig' || name === 'move_camera' || name === 'look_at') {
    add(str(i.camera), name === 'camera_rig' ? 'read' : 'edited');
    if (name === 'look_at') for (const id of ids(i.elements)) add(id, 'read');
    return out;
  }
  if (name === 'read_item' && str(i.kind) === 'element') {
    // an element is named "<composition>#<element>"
    const parts = str(i.name).split('#');
    if (parts.length > 1) add(parts[parts.length - 1]!, 'read', parts[0]);
    return out;
  }
  const kind: TouchKind | undefined = READS.has(name) ? 'read' : EDITS.has(name) ? 'edited' : ADDS.has(name) ? 'added' : undefined;
  if (kind) {
    for (const id of [str(i.element), str(i.layer), ...ids(i.elements, 'element', 'id'), ...ids(i.layers, 'layer')]) add(id, kind);
    if (ADDS.has(name)) add(str(i.id), 'added');
    // what align and distribute moved
    for (const a of [i.align, i.distribute].flat()) for (const id of ids(rec(a).elements, 'element', 'id')) add(id, 'edited');
  }
  if (name === 'patch_composition')
    for (const p of Array.isArray(i.patch) ? i.patch : []) {
      const op = rec(p);
      const path = str(op.path);
      // elements added whole: at the end of a list, or the list itself
      if (/^(\/elements\/[^/]+)*\/elements(\/-|\/\d+)?$/.test(path) && op.op !== 'remove' && op.value !== undefined) {
        for (const id of Array.isArray(op.value) ? ids(op.value, 'id') : [str(rec(op.value).id)]) add(id, 'added');
        if (!/\/\d+$/.test(path) || op.op === 'add') continue;
      }
      // the last element a path goes through, by its id (a path by index names none)
      const steps = [...path.matchAll(/\/elements\/([^/]+)/g)].map((m) => m[1]!);
      const last = steps[steps.length - 1];
      if (!last || /^\d+$|^-$/.test(last)) continue;
      const whole = new RegExp(`/elements/${last.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`).test(path);
      add(last, whole && op.op === 'remove' ? 'removed' : 'edited');
    }
  if (name === 'remove' && str(i.kind) === 'element') {
    const parts = str(i.id).split('#');
    if (parts.length > 1) add(parts[parts.length - 1]!, 'removed', parts[0]);
  }
  return out;
}

/** What the reply's change list says of an element, by its kind: added, removed or changed since the reply began. */
const KIND_OF: Record<Unit['status'], TouchKind> = { added: 'added', removed: 'removed', changed: 'edited' };
const unitOf = (units: Unit[], t: Pick<Touch, 'composition' | 'id'>) =>
  units.find((u) => u.kind === 'layer' && u.layer === t.id && (!u.composition || u.composition === t.composition));

/** The elements each of a reply's calls touched, in the order of the calls: read from their arguments, then made sure
 * by the reply's change list (`units`, none before it has loaded). `nameOf` gives an element's id from the name an
 * operation may name it by. */
export function touchesOf(calls: ToolCall[], units: Unit[] = [], nameOf: (composition: string, id: string) => string = (_, id) => id): Touch[][] {
  const flat = calls.map((c) => (c.ok === false ? [] : callsOf(c)));
  const said = flat.map((cs) => cs.flatMap(named).map((t) => ({ ...t, id: nameOf(t.composition, t.id) })));
  // an edit the change list knows better: the first call that changed an element the reply added added it, and the
  // last one that changed an element the reply removed removed it (a read stays a read)
  const key = (t: Pick<Touch, 'composition' | 'id'>) => `${t.composition}#${t.id}`;
  const changing = said.flatMap((ts, k) => ts.filter((t) => t.kind !== 'read').map((t) => ({ k, key: key(t) })));
  const sure = said.map((ts, k) =>
    ts.map((t): Touch => {
      const u = t.kind === 'edited' ? unitOf(units, t) : undefined;
      const mine = changing.filter((x) => x.key === key(t)).map((x) => x.k);
      if (u?.status === 'added' && mine[0] === k) return { ...t, kind: 'added' };
      if (u?.status === 'removed' && mine[mine.length - 1] === k) return { ...t, kind: 'removed' };
      return t;
    }),
  );
  // what changed that no call names: the call that wrote that composition whole, the latest one when several did
  const claimed = new Set(sure.flat().map(key));
  for (const u of units) {
    if (u.kind !== 'layer' || !u.layer || !u.composition || claimed.has(key({ composition: u.composition, id: u.layer }))) continue;
    for (let k = flat.length - 1; k >= 0; k--) {
      const whole = flat[k]!.some((c) => {
        const name = opName(c.name);
        if (!WHOLE.has(name) || compositionOf(name, rec(c.input)) !== u.composition) return false;
        // a patch or an edit that named what it changed changed nothing else, unless it ran a script or a path by index
        if (!NAMING.has(name) || !said[k]!.length) return true;
        const i = rec(c.input);
        return !!i.script || (Array.isArray(i.patch) && i.patch.some((p) => /\/elements\/\d+/.test(str(rec(p).path))));
      });
      if (whole) {
        sure[k]!.push({ composition: u.composition, id: u.layer, kind: KIND_OF[u.status] });
        claimed.add(key({ composition: u.composition, id: u.layer }));
        break;
      }
    }
  }
  return sure;
}

// ---- what else a call names that has a place of its own: a composition (at a moment, for a look), an asset, a reference
// video, a skill or a rule. Pressed, each opens where the library opens it.
export type ItemKind = 'composition' | 'asset' | 'reference' | 'skill' | 'rule';
export type Item = { kind: ItemKind; name: string; change: TouchKind; t?: number };

/** Operations that make, take away or change a composition (any other that names one reads it). */
const MAKES = new Set(['new_composition']);
const DROPS = new Set(['delete_composition']);
const CHANGES = new Set(
  'set_props set_motion set_keyframe set_param stagger_layers move_element edit_elements patch_composition put_composition set_format nest_composition add_code add_sound add_captions add_adjustment paste_elements set_label add_camera add_null link_value set_parent move_camera look_at set_speed freeze_frame'.split(
    ' ',
  ),
);
/** Operations that look at a moment: the moments they asked for. */
const MOMENTS = new Set(['look', 'still', 'elements_at', 'preview', 'render', 'sheet', 'mark_example', 'add_note']);
/** A time as an operation takes it: seconds, or "80f"/"4b" (left to the composition: only seconds are read here). */
const seconds = (v: unknown): number | undefined =>
  typeof v === 'number' && isFinite(v) ? v : typeof v === 'string' && /^\d+(\.\d+)?s?$/.test(v.trim()) ? parseFloat(v) : undefined;
/** The moments a call asked for: t (one, a list, or a list sent as text), or the start of from..to. */
function momentsOf(i: In): number[] {
  let t = i.t;
  if (typeof t === 'string' && t.trim().startsWith('['))
    try {
      t = JSON.parse(t);
    } catch {
      /* read as one */
    }
  const ts = (Array.isArray(t) ? t : t === undefined ? [] : [t]).map(seconds).filter((x): x is number => x !== undefined);
  if (ts.length) return ts;
  const from = seconds(i.from);
  return from === undefined ? [] : [from];
}
/** A ref as lookup and read_item name one: "skill:brief", { kind, id }. */
const REF_KINDS: Record<string, ItemKind> = { composition: 'composition', asset: 'asset', reference: 'reference', skill: 'skill', rule: 'rule' };
function refItem(r: unknown): Item | undefined {
  const [kind, ...rest] = typeof r === 'string' ? r.split(':') : [str(rec(r).kind), str(rec(r).id)];
  const name = rest.join(':');
  const k = REF_KINDS[kind ?? ''];
  return k && name ? { kind: k, name, change: 'read' } : undefined;
}

function itemsNamed(c: ToolCall): Item[] {
  const name = opName(c.name);
  const i = rec(c.input);
  const out: Item[] = [];
  const add = (it: Item | undefined) => {
    if (it?.name && !out.some((x) => x.kind === it.kind && x.name === it.name && x.t === it.t)) out.push(it);
  };
  const comp = compositionOf(name, i);
  if (comp) {
    const change: TouchKind = MAKES.has(name) ? 'added' : DROPS.has(name) ? 'removed' : CHANGES.has(name) ? 'edited' : 'read';
    const ts = MOMENTS.has(name) ? momentsOf(i) : [];
    if (ts.length) for (const t of ts) add({ kind: 'composition', name: comp, change, t });
    else add({ kind: 'composition', name: comp, change });
  }
  if (name === 'look' || name === 'compare') {
    const ts = momentsOf(i);
    for (const t of ts.length ? ts : [undefined])
      add(str(i.reference) ? { kind: 'reference', name: str(i.reference), change: 'read', ...(t === undefined ? {} : { t }) } : undefined);
  }
  if (!comp && str(i.asset)) add({ kind: 'asset', name: str(i.asset), change: name === 'delete_asset' ? 'removed' : name === 'put_asset' ? 'edited' : 'read' });
  if (name === 'get_asset' || name === 'put_asset' || name === 'delete_asset')
    add({ kind: 'asset', name: str(i.name), change: name === 'delete_asset' ? 'removed' : name === 'put_asset' ? 'edited' : 'read' });
  if (name === 'lookup') for (const r of [i.ref].flat()) add(refItem(r));
  if (name === 'read_item' && REF_KINDS[str(i.kind)] && str(i.kind) !== 'composition')
    add({ kind: REF_KINDS[str(i.kind)]!, name: str(i.name), change: 'read' });
  if (name === 'read_item' && str(i.kind) === 'composition') add({ kind: 'composition', name: str(i.name), change: 'read' });
  if (name === 'Skill' && str(i.skill)) add({ kind: 'skill', name: str(i.skill), change: 'read' });
  return out;
}

/** What each of a reply's calls named that has a place of its own, in the order of the calls. */
export const itemsOf = (calls: ToolCall[]): Item[][] => calls.map((c) => (c.ok === false ? [] : callsOf(c).flatMap(itemsNamed)));
