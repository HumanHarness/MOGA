// The elements a tool call touched, for the chips under its row in the conversation: what it read, added, edited or
// removed, each in the composition it is in. Read from the arguments that say it (an element named, a JSON Patch path,
// the id given to a new one), then made sure by the reply's change list (ops/review.ts units: what the files hold now
// against before the reply), which also gives the elements a call that rewrote a whole composition, or edited by a
// script, changed without naming them. Nothing here reaches the model: the chips are the Studio's own reading.
// What it reads of a call and of the change list's units (api.ts ToolCall, Unit): kept here so the tests run it in Node.
export type ToolCall = { name: string; input?: unknown; ok?: boolean };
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
const READS = new Set(['look', 'get_composition', 'preview', 'render', 'still', 'motion', 'mark_example', 'add_note']);
/** Operations that change the elements they name. */
const EDITS = new Set(['set_props', 'set_motion', 'set_keyframe', 'stagger_layers', 'move_element', 'edit_elements']);
/** Operations that add the element their id names. */
const ADDS = new Set(['add_code', 'add_sound', 'add_adjustment', 'nest_composition']);
/** Operations that may change elements they do not name (a whole composition written, a script run, an element added
 * without an id given): what changed in their composition that no other call of the reply names is theirs. */
const WHOLE = new Set(
  'put_composition patch_composition edit_elements new_composition add_code add_sound add_adjustment nest_composition paste_elements'.split(' '),
);
/** Of those, the ones that changed something only by what they name, once they name anything. */
const NAMING = new Set(['edit_elements', 'patch_composition']);

/** The calls a call made: run { calls } (or one run { name, input }) is the calls it ran. */
export function callsOf(c: ToolCall): ToolCall[] {
  if (opName(c.name) !== 'run') return [c];
  const i = rec(c.input);
  const list = Array.isArray(i.calls) ? i.calls : i.name ? [i] : [];
  return list.map((x) => ({ name: str(rec(x).name), input: rec(x).input ?? {}, ok: c.ok }));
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
