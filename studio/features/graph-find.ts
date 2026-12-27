// What the node search lists (VeReach, 2026-12-14: a search like Ctrl/⌘+K over a layer's graph, opened by letting a
// wire go on the background, by a right click there, or by Shift+A). Opened from an output, it lists the kinds a new node
// can be that take that output (chosen, the new node is written taking it) and every input of a node already in the
// graph that takes it (chosen, the wire is written). Opened elsewhere, it lists the kinds that can be added (one that
// takes others takes the node picked, when there is one) and the nodes in the graph, to go to. Words narrow the list by
// kind, id, input and type; chips narrow it by the type a row gives out and by new or already there. Whether a new node
// can take what is asked of it is the core's own answer (addNode), so the list never offers what would be refused. Pure.
import { addNode, isEffect, pictureOf, takesIn, type NodeEdit } from '../../core/node-edits.ts';
import { isPicture, type TsxEl } from '../../core/tsx-tree.ts';
import { newId, STARTS, wireChoices } from './graph-gesture.ts';
import { outType, type Box, type PortType } from './graph-model.ts';

/** The effects a new node can be (nodes.md, node catalogue): each takes one picture and is written into the chain from
 * Draw to Output by the core (addNode). `Displace` is left out: it also takes a map, a second picture only a wire gives. */
export const FIND_EFFECTS = ['Blur', 'Glow', 'Shadow', 'Grade'];
/** The kinds a new node can be, in the order listed: shapes and text, what works on paths, copies and layouts,
 * particles, then the effects. `Units` and `Instances` are left out: each also names a second node in `of` (the text it
 * splits, what it draws at each particle), which only a wire gives. */
export const FIND_KINDS = [
  'Rect',
  'Ellipse',
  'Star',
  'Polygon',
  'Path',
  'Text',
  'Union',
  'Subtract',
  'Intersect',
  'Xor',
  'Morph',
  'Outline',
  'Trim',
  'Repeat',
  'Row',
  'Column',
  'Emitter',
  'Solver',
  ...FIND_EFFECTS,
];
const isFindEffect = (tag: string) => FIND_EFFECTS.includes(tag);

/** A row: a new node of a kind (taking `inputs`; `why` when it cannot be added now), an input of a node in the graph
 * that a wire from `from` goes to, or a node in the graph to go to. `gives` is the type it gives out. */
export type Found =
  | { key: string; kind: 'new'; tag: string; gives: PortType | null; inputs: string[]; why?: string }
  | { key: string; kind: 'wire'; node: string; tag: string; port: string; gives: PortType | null; edit: NodeEdit }
  | { key: string; kind: 'node'; node: string; tag: string; gives: PortType | null };

/** A chip: the type a row gives out, or whether it is new or already in the graph. */
export type FindChip = PortType | 'new' | 'here';
export const FIND_TYPES: PortType[] = ['Path', 'Vector', 'Pixel', 'Points'];

/** Where the search was opened from: a wire let go from `from`'s output, or (`from` null) the boxes picked, `taking`
 * (a Subtract or a Morph takes two of them). */
export type FindFrom = { from: string | null; taking: string[] };

/** Every row for the layer's graph, before words and chips. */
export function findRows(layer: TsxEl, boxes: Box[], at: FindFrom): Found[] {
  const ids = layer.children.map((c) => c.id);
  const out: Found[] = [];
  // a video or an image is one picture, which only effects go on
  for (const tag of isPicture(layer) ? FIND_EFFECTS : FIND_KINDS) {
    const id = newId(tag, ids);
    const attrs = STARTS[tag] ?? {};
    // an effect picked from elsewhere goes after the picture picked (Draw or an effect), else at the end of the chain
    const last = at.taking[at.taking.length - 1];
    const inputs = at.from ? [at.from] : takesIn(tag) ? at.taking : isFindEffect(tag) && last && inChain(layer, last) ? [last] : [];
    const w = addNode(layer, { id, tag, attrs }, inputs);
    // a Grade is an effect, and gives a picture, once it takes one
    const gives = isFindEffect(tag) ? 'Pixel' : outType({ id, tag, attrs, children: [] });
    if (w.ok) out.push({ key: `new-${tag}`, kind: 'new', tag, gives, inputs });
    // from a wire only what takes it; elsewhere a kind that takes others is listed, and says what it needs
    else if (!at.from) out.push({ key: `new-${tag}`, kind: 'new', tag, gives, inputs, why: w.why });
  }
  if (at.from) {
    for (const c of wireChoices(layer, boxes, at.from)) {
      const b = boxes.find((x) => x.id === c.node)!;
      for (const p of c.ports) out.push({ key: `wire-${c.node}-${p.port}`, kind: 'wire', node: c.node, tag: b.tag, port: p.port, gives: b.out, edit: p.edit });
    }
  } else for (const b of boxes) out.push({ key: `node-${b.id}`, kind: 'node', node: b.id, tag: b.tag, gives: b.out });
  return out;
}

/** Whether `id` is a picture of the layer an effect can take: the one its chain starts from or one of its effects. */
const inChain = (layer: TsxEl, id: string) => id === pictureOf(layer) || layer.children.some((x) => x.id === id && isEffect(x));

const norm = (s: string) => s.normalize('NFKC').toLowerCase().trim();
/** The words a row is found by: its kind, its node's id and input, its type. */
export const wordsOf = (f: Found) => [f.tag, f.kind === 'new' ? '' : f.node, f.kind === 'wire' ? f.port : '', f.gives ?? ''].filter(Boolean);

/** The rows every word matches (the start of one of its words first), and the chips let through: a type chip lets a
 * row through by what it gives out, a new/here chip by where it is; chips of one kind widen, of both kinds narrow.
 * `named` gives the words a person calls a row's kind by in the Studio's language (an effect's name and what it does),
 * so 发光 finds a Glow. */
export function findMatch(rows: Found[], q: string, chips: FindChip[], named: (f: Found) => string[] = () => []): Found[] {
  const types = chips.filter((c): c is PortType => c !== 'new' && c !== 'here');
  const where = chips.filter((c) => c === 'new' || c === 'here');
  const words = norm(q).split(/\s+/).filter(Boolean);
  const scored: { f: Found; s: number; i: number }[] = [];
  rows.forEach((f, i) => {
    if (types.length && !(f.gives && types.includes(f.gives))) return;
    if (where.length && !where.includes(f.kind === 'new' ? 'new' : 'here')) return;
    let s = 0;
    for (const w of words) {
      const best = Math.max(0, ...[...wordsOf(f), ...named(f)].map((x) => (norm(x) === w ? 3 : norm(x).startsWith(w) ? 2 : norm(x).includes(w) ? 1 : 0)));
      if (!best) return;
      s += best;
    }
    scored.push({ f, s, i });
  });
  const off = (f: Found) => (f.kind === 'new' && f.why ? 1 : 0);
  return scored.sort((a, b) => off(a.f) - off(b.f) || b.s - a.s || a.i - b.i).map((x) => x.f);
}
