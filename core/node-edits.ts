// The Studio's writes to a layer's nodes (docs/decisions/nodes.md, sections 6 to 8), on the TSX tree live sync carries
// (core/tsx-tree.ts). Nothing in a layer is implicit: `<Draw in={[ref(..)]}>` names what is drawn, in stacking order,
// each node names the nodes it takes, each written above it, and `<Output in={ref(..)}>` names what the layer shows.
// Every write here keeps that true and writes each wire it makes where the file shows it: a node added goes into
// Draw's list, a node taken by another leaves it, a node no longer taken goes back. A write lint would refuse is
// refused here, with the reason, and changes nothing. The engine reads the same rules (engine/format/src/format.rs `drawn`,
// `inputs`); formal/node-lint models them. Pure: a write answers a new layer and never changes the one it was given.

import { canonValue, freeId, isPicture, isPictureEffect, NOTES, type TsxEl, type TsxTree } from './tsx-tree.ts';
import { idsIn, isTrackTree } from './tsx-tracks.ts';
import { valueOf } from './tsx-values.ts';

/** What a node of each kind takes in `in`: its least and most inputs, all Paths, (`any`) any node that is drawn, as a
 * copy or a layout takes it, or (`points`) particles, an `<Emitter>`'s or a `<Solver>`'s. */
const TAKES: Record<string, { least: number; most: number; says: string; any?: true; points?: true; text?: true }> = {
  Union: { least: 1, most: Infinity, says: 'one or more Paths' },
  Intersect: { least: 1, most: Infinity, says: 'one or more Paths' },
  Xor: { least: 1, most: Infinity, says: 'one or more Paths' },
  Subtract: { least: 2, most: Infinity, says: 'two or more Paths: the first minus the rest' },
  Morph: { least: 2, most: 2, says: 'exactly two Paths: from and to' },
  Outline: { least: 1, most: 1, says: 'exactly one <Text>', text: true },
  Trim: { least: 1, most: 1, says: 'exactly one Path' },
  Repeat: { least: 1, most: Infinity, says: 'one or more nodes: what each copy draws, in order', any: true },
  Row: { least: 1, most: Infinity, says: 'one or more nodes: what it lays out, in order', any: true },
  Column: { least: 1, most: Infinity, says: 'one or more nodes: what it lays out, in order', any: true },
  Units: { least: 1, most: Infinity, says: 'one or more nodes: what each unit draws, in order', any: true },
  Solver: { least: 1, most: 1, says: 'exactly one set of particles', points: true },
  Instances: { least: 1, most: 1, says: 'exactly one set of particles', points: true },
};
/** The kinds whose output is particles, drawn only by an `<Instances>` (`of` names what it draws at each). */
const POINTS = new Set(['Emitter', 'Solver']);
export const isPoints = (kind: string) => POINTS.has(kind);
// Only these paths can be drawn on their own. Operations such as Union need inputs in an existing layer.
const SHAPES = new Set(['Rect', 'Ellipse', 'Polygon', 'Star', 'Path']);
/** The kinds whose output is a Path (what a path operation takes), as the engine's `is_path` has them. */
const PATHS = new Set([...SHAPES, ...Object.keys(TAKES).filter((k) => !TAKES[k]!.any && !TAKES[k]!.points)]);
/** The side inputs a node names besides `in`, each one node: what an `<Instances>` draws and a `<Units>` splits (`of`),
 * the path an `<Emitter>` gives birth on (`from`) and a `<Text>` runs along (`path`). */
const SIDE = ['of', 'from', 'path'] as const;
const sideOf = (n: TsxEl) => SIDE.flatMap((a) => (n.attrs[a] !== undefined && n.tag !== 'Section' ? (refsOf(n.attrs[a]) ?? []) : []));
const WIRES = new Set(['Draw', 'Output']);
/** The attribute naming what a note is about (`about`), or what a section holds (`of`). */
export const namesAttr = (tag: string) => (tag === 'Section' ? 'of' : 'about');
export const isNote = (e: TsxEl) => NOTES.has(e.tag);
/** Whether a layer's child is an effect: it takes the picture Draw or another effect makes (`<Blur>`, `<Glow>`,
 * `<Shadow>`, `<Displace>`; a `<Grade>`, a `<Shader>` or a shader file's instance, `<Vignette>`, with `in`), and is
 * written between Draw and Output. Any other tag with `in` is a path operation or a layout. */
export const isEffect = (e: TsxEl) =>
  ['Blur', 'Glow', 'Shadow', 'Displace'].includes(e.tag) || (e.attrs.in !== undefined && !(e.tag in TAKES) && !WIRES.has(e.tag) && !NOTES.has(e.tag));
/** The kinds a node added to a layer is an effect of (engine/format/src/format.rs `is_effect`): a `<Grade>` too, which is
 * one once it takes `in`. */
const EFFECTS = new Set(['Grade', 'Blur', 'Glow', 'Shadow', 'Displace']);

export const takesIn = (kind: string) => kind in TAKES;
/** Whether a node of this kind takes any node (a copy, a layout), not only Paths. */
export const takesAny = (kind: string) => TAKES[kind]?.any === true;
export const isPath = (kind: string) => PATHS.has(kind);
/** Whether a node of kind `tag` fits what `k` takes, and what it takes when it does not. */
const fits = (k: (typeof TAKES)[string], tag: string) => (k.text ? tag === 'Text' : k.points ? isPoints(tag) : k.any ? !isPoints(tag) : isPath(tag));
const takesWhat = (k: (typeof TAKES)[string]) => (k.text ? 'a <Text>' : k.points ? 'particles' : k.any ? 'what is drawn' : 'Paths');

/** The ids an `in` value names: `{ref("a")}` or `{[ref("a"), ref("b")]}`; null when it is written any other way. */
export function refsOf(src: string | undefined): string[] | null {
  if (src === undefined) return [];
  const m = /^\{\s*(\[([\s\S]*)\]|ref\(\s*(?:"([^"]*)"|'([^']*)')\s*\))\s*\}$/.exec(src.trim());
  if (!m) return null;
  if (m[3] !== undefined || m[4] !== undefined) return [m[3] ?? m[4]!];
  const body = m[2]!.trim();
  if (!body) return [];
  const out: string[] = [];
  for (const part of body.split(',')) {
    const r = /^\s*ref\(\s*(?:"([^"]*)"|'([^']*)')\s*\)\s*$/.exec(part);
    if (!r) return null;
    out.push(r[1] ?? r[2]!);
  }
  return out;
}
export const refList = (ids: string[]) => `{[${ids.map((i) => `ref("${i}")`).join(', ')}]}`;
export const refOne = (id: string) => `{ref("${id}")}`;

/** A layer read as its graph: its nodes in source order, what each takes, Draw's list, and its Draw and Output. */
export type Graph = {
  nodes: TsxEl[];
  takes: Map<string, string[]>;
  draw?: TsxEl;
  output?: TsxEl;
  /** the effects, in the order written */
  effects: TsxEl[];
  drawn: string[];
  /** the layer's `<Note>`s, in the order written: kept where they stand by every write */
  notes: TsxEl[];
};
export function graphOf(of: TsxEl): Graph {
  const layer = wired(of);
  const nodes = layer.children.filter((c) => !WIRES.has(c.tag) && !isNote(c) && !isEffect(c));
  const takes = new Map<string, string[]>();
  // one that holds its inputs as children (`<Outline><Text … /></Outline>`) takes nothing by wire
  for (const n of nodes) if (takesIn(n.tag) && (n.attrs.in !== undefined || !n.children.length)) takes.set(n.id, refsOf(n.attrs.in) ?? []);
  const draw = layer.children.find((c) => c.tag === 'Draw');
  const output = layer.children.find((c) => c.tag === 'Output');
  const effects = layer.children.filter(isEffect);
  return { nodes, takes, draw, output, effects, drawn: (draw && refsOf(draw.attrs.in)) ?? [], notes: layer.children.filter(isNote) };
}
/** A video's or an image's effects with the wires their order stands for: the first takes the layer itself, each the one
 * above it, and an Output shows the last. The file holds none of these (nodes.md, a picture's effects), so two people
 * adding and deleting effects at once never leave a wire to nothing. Its sound's effects are left out: they are no part
 * of the picture. Any other layer is as it is. */
export function wired(layer: TsxEl): TsxEl {
  if (!isPicture(layer)) return layer;
  let from = layer.id;
  const children = layer.children.flatMap((c) => {
    if (isNote(c)) return [c];
    if (WIRES.has(c.tag) || !isPictureEffect(layer.tag, c)) return [];
    const el = { ...c, attrs: { ...c.attrs, in: refOne(from) } };
    from = c.id;
    return [el];
  });
  const id = freeId(`${layer.id}-out`, new Set(layer.children.map((c) => c.id)));
  return { ...layer, children: [...children, { id, tag: 'Output', attrs: { in: refOne(from) }, children: [] }] };
}
/** A layer's child as its graph has it: a video's or an image's effect with the wire its place stands for. */
export const asNode = (layer: TsxEl, child: TsxEl): TsxEl =>
  (isPictureEffect(layer.tag, child) && wired(layer).children.find((c) => c.id === child.id)) || child;
/** The picture a layer's effects start from: what its Draw stacks, or, for a video or an image, the layer itself. */
export const pictureOf = (layer: TsxEl, g = graphOf(layer)) => (isPicture(layer) ? layer.id : g.draw?.id);
/** The nodes that take this one, by `in`, or as a side input: a `<Displace>`'s `map`, an `<Instances>`'s `of` (`SIDE`). */
export const takersOf = (g: Graph, id: string) => [
  ...[...g.takes].filter(([, ins]) => ins.includes(id)).map(([d]) => d),
  ...g.nodes.filter((n) => sideOf(n).includes(id)).map((n) => n.id),
  ...g.effects.filter((e) => e.attrs.map !== undefined && (refsOf(e.attrs.map) ?? []).includes(id)).map((e) => e.id),
];

/** A node's state, shown on its box, its row and its line (nodes.md, states of a node). */
export type NodeState = 'drawn' | 'taken' | 'unused';
export function stateOf(g: Graph, id: string): NodeState {
  if (takersOf(g, id).length) return 'taken';
  return g.drawn.includes(id) ? 'drawn' : 'unused';
}
/** Every node's state at once, in one pass over the graph: what `stateOf` says of each, without its scan per node (a
 * layer of 200 nodes asks for all of them on every pick). */
export function statesOf(g: Graph): Map<string, NodeState> {
  const taken = new Set<string>();
  for (const ins of g.takes.values()) for (const i of ins) taken.add(i);
  for (const n of g.nodes) for (const i of sideOf(n)) taken.add(i);
  for (const e of g.effects) if (e.attrs.map !== undefined) for (const i of refsOf(e.attrs.map) ?? []) taken.add(i);
  const drawn = new Set(g.drawn);
  return new Map(g.nodes.map((n) => [n.id, taken.has(n.id) ? 'taken' : drawn.has(n.id) ? 'drawn' : 'unused']));
}

/** What a write answers: the layer after it, or why it was refused (the layer unchanged). */
export type Written = { ok: true; layer: TsxEl } | { ok: false; why: string };
const refuse = (why: string): Written => ({ ok: false, why });

/** A layer with its Draw and Output, written once, so every write below finds them; a new `<Layer>` is made so. */
export function newLayer(id: string, attrs: Record<string, string> = {}, taken = new Set<string>()): TsxEl {
  const draw = freeId(`${id}-draw`, taken);
  return {
    id,
    tag: 'Layer',
    attrs,
    children: [
      { id: draw, tag: 'Draw', attrs: { in: refList([]) }, children: [] },
      { id: freeId(`${id}-out`, taken), tag: 'Output', attrs: { in: refOne(draw) }, children: [] },
    ],
  };
}

/** The layer with its nodes in this order, Draw's list as given, and Draw and Output after them. Each note stays where
 * it stood: before what followed it (`renamed` says what that is called now), at the end when nothing did; a new one
 * goes just above the first node it is about, so it reads beside them in the code, or after the nodes when it is about
 * none. */
function rebuild(layer: TsxEl, nodes: TsxEl[], drawn: string[], notes = graphOf(layer).notes, renamed = (id: string) => id): TsxEl {
  const g = graphOf(layer);
  const draw = g.draw ?? { id: `${layer.id}-draw`, tag: 'Draw', attrs: {}, children: [] };
  const output = g.output ?? { id: `${layer.id}-out`, tag: 'Output', attrs: { in: refOne(draw.id) }, children: [] };
  const out = isPicture(layer)
    ? layer.children.filter((c) => !isNote(c))
    : [...nodes, { ...draw, attrs: { ...draw.attrs, in: refList(drawn) } }, ...g.effects, output];
  const was = layer.children;
  for (const n of notes) {
    const i = was.findIndex((c) => renamed(c.id) === n.id && isNote(c));
    let at = -1;
    if (i < 0) {
      // a new note: just above the first of what it is about, in the file's order; else after the nodes
      const about = new Set(aboutOf(n));
      at = out.findIndex((c) => about.has(c.id));
      if (at < 0) at = out.findIndex((c) => c.id === draw.id);
    } else for (let j = i + 1; j < was.length && at < 0; j++) if (!isNote(was[j]!)) at = out.findIndex((c) => c.id === renamed(was[j]!.id));
    out.splice(at < 0 ? out.length : at, 0, n);
  }
  return { ...layer, children: out };
}

/** The ids a note's `about` names (`{ref("a")}` or `{[ref("a"), ref("b")]}`), none when it has none. */
export const aboutOf = (n: TsxEl) => refsOf(n.attrs[namesAttr(n.tag)]) ?? [];
/** What a note or a frame in a layer may name: its nodes and its effects. */
const namable = (g: Graph) => new Set([...g.nodes, ...g.effects].map((n) => n.id));
const namesAny = (n: TsxEl) => n.attrs[namesAttr(n.tag)] !== undefined;
/** A note with `about` naming these, or without `about` when it names none. */
function about(n: TsxEl, ids: string[]): TsxEl {
  const attrs = { ...n.attrs };
  const k = namesAttr(n.tag);
  // a section holding nothing is kept, empty; a note about nothing has no `about`
  if (n.tag === 'Section') attrs[k] = refList(ids);
  else if (ids.length) attrs[k] = ids.length === 1 ? refOne(ids[0]!) : refList(ids);
  else delete attrs[k];
  return { ...n, attrs };
}

/** Why a note's `about` or a section's `of` cannot be taken: written other than as refs, or naming what `names` lacks. */
function namesWhy(n: TsxEl, names: Set<string>, what: string): string | null {
  const k = namesAttr(n.tag);
  if (n.tag === 'Marker') return n.attrs.about !== undefined || n.attrs.of !== undefined ? 'a <Marker> marks a moment: it takes `id`, `at` and `text`' : null;
  if (refsOf(n.attrs[k]) === null) return `a <${n.tag}>'s \`${k}\` names them as {[ref("a"), ref("b")]}`;
  for (const r of aboutOf(n)) if (!names.has(r)) return `a <${n.tag}> names ${what}; \`${r}\` is not one`;
  return null;
}

/** A note added to a layer, written after its nodes: never a node, so it takes nothing and is not drawn. */
function addNote(layer: TsxEl, note: { id: string; tag: string; attrs?: Record<string, string> }): Written {
  if (note.tag === 'Marker') return refuse('a <Marker> marks a moment of the composition: it is written straight in it, not in a layer');
  const g = graphOf(layer);
  const names = namable(g);
  const el: TsxEl = { id: note.id, tag: note.tag, attrs: { ...note.attrs }, children: [] };
  const why = namesWhy(el, names, `the nodes of layer \`${layer.id}\``);
  if (why) return refuse(why);
  return { ok: true, layer: rebuild(layer, g.nodes, g.drawn, [...g.notes, el]) };
}

/** The nodes in an order where each is below every node it takes, as near the order given as can be. */
function topo(nodes: TsxEl[], takes: Map<string, string[]>): TsxEl[] | null {
  const out: TsxEl[] = [];
  const done = new Set<string>();
  const doing = new Set<string>();
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const visit = (n: TsxEl): boolean => {
    if (done.has(n.id)) return true;
    if (doing.has(n.id)) return false;
    doing.add(n.id);
    for (const s of takes.get(n.id) ?? []) {
      const m = byId.get(s);
      if (m && !visit(m)) return false;
    }
    doing.delete(n.id);
    done.add(n.id);
    out.push(n);
    return true;
  };
  for (const n of nodes) if (!visit(n)) return null;
  return out;
}

/** Every node a node takes, followed through every wire. */
export function upstream(g: Graph, id: string): Set<string> {
  const seen = new Set<string>();
  const walk = (x: string) => {
    for (const s of g.takes.get(x) ?? []) {
      if (seen.has(s)) continue;
      seen.add(s);
      walk(s);
    }
  };
  walk(id);
  return seen;
}

/** The attributes that place a layer in its composition and time (the engine's PLACE and its time).
 * When a Layer or Units draws the text, that container takes these attributes. */
export const TEXT_PLACEMENT = [
  'start',
  'duration',
  'x',
  'y',
  'anchorX',
  'anchorY',
  'position',
  'motionPath',
  'motionProgress',
  'threeD',
  'originZ',
  'rotate',
  'rotateX',
  'rotateY',
  'scale',
  'scaleX',
  'scaleY',
  'scaleZ',
  'opacity',
  'z',
  'fixed',
  'front',
  'when',
  'motionBlur',
  'motionBlurOff',
  'blur',
  'parent',
  'matte',
  'matteMode',
  'off',
  'solo',
  'muted',
  'locked',
  'label',
];

/** Whether an element of the composition is drawn as a layer of one node: a text, or a component of a file placed in it
 * (another composition nested here is one). */
export const oneDrawing = (el: TsxEl, tree?: TsxTree) => el.tag === 'Text' || !!tree?.definitions?.[el.tag];

/** The first picture effect on a text or a placed component makes its drawing explicit. The layer keeps its identity,
 * time, switches and placement. Its sole node keeps the rest: the editable words, typography and animator, or the
 * component's parameters (one named as a switch is stays its parameter), its speed and its box. */
function layerDrawing(el: TsxEl, tree?: TsxTree): TsxEl {
  const taken = tree ? idsIn(tree) : new Set<string>();
  const params = tree?.definitions?.[el.tag]?.inputs ?? {};
  const attrs: TsxEl['attrs'] = {};
  const own: TsxEl['attrs'] = {};
  for (const [name, src] of Object.entries(el.attrs)) (!(name in params) && (name === 'blend' || TEXT_PLACEMENT.includes(name)) ? attrs : own)[name] = src;
  const node = { id: freeId(el.id + (el.tag === 'Text' ? '-text' : '-comp'), taken), tag: el.tag, attrs: own, children: [] };
  return rebuild({ ...el, ...newLayer(el.id, attrs, taken) }, [node], [node.id]);
}

/** add_nodes: a node of `kind` written last among the nodes. A path operation takes `inputs` (the picked nodes), which
 * leave Draw's list; the new node goes into it, at the top of the stacking. */
export function addNode(layer: TsxEl, node: { id: string; tag: string; attrs?: Record<string, string> }, inputs: string[] = [], tree?: TsxTree): Written {
  if (oneDrawing(layer, tree)) {
    if (layer.children.length || !EFFECTS.has(node.tag) || node.tag === 'Displace' || inputs.length)
      return refuse(`\`${layer.id}\` (<${layer.tag}>) takes a picture effect with no other inputs`);
    return addNode(layerDrawing(layer, tree), node);
  }
  if (isPicture(layer) && !NOTES.has(node.tag) && !WIRES.has(node.tag) && (!EFFECTS.has(node.tag) || node.tag === 'Displace'))
    return refuse(`\`${layer.id}\` (<${layer.tag}>) is a picture: it takes effects of a picture with no other inputs, not <${node.tag}>`);
  const g = graphOf(layer);
  if (layer.children.some((c) => c.id === node.id)) return refuse(`\`${node.id}\` is taken in layer \`${layer.id}\``);
  if (WIRES.has(node.tag))
    return refuse(
      isPicture(layer) ? `a <${layer.tag}> has no <${node.tag}>: its effects run in the order written` : `a layer has one <${node.tag}>, written with it`,
    );
  if (NOTES.has(node.tag)) return inputs.length ? refuse(`a <${node.tag}> takes no inputs; its \`about\` names what it is about`) : addNote(layer, node);
  if (EFFECTS.has(node.tag)) return addEffect(layer, node, inputs);
  const takes = TAKES[node.tag];
  if (takes) {
    if (inputs.length < takes.least || inputs.length > takes.most) return refuse(`<${node.tag}> takes ${takes.says}; ${inputs.length} picked`);
    for (const s of inputs) {
      const m = g.nodes.find((n) => n.id === s);
      if (!m) return refuse(`\`${s}\` is not a node of layer \`${layer.id}\``);
      if (!fits(takes, m.tag)) return refuse(`<${node.tag}> takes ${takesWhat(takes)}; \`${s}\` (<${m.tag}>) is not`);
    }
  } else if (inputs.length) return refuse(`<${node.tag}> takes no inputs`);
  const el: TsxEl = { id: node.id, tag: node.tag, attrs: { ...node.attrs, ...(takes ? { in: refList(inputs) } : {}) }, children: [] };
  // particles are drawn only by an <Instances> naming them: Draw stacks what is drawn, so they stay out of its list
  const drawn = [...g.drawn.filter((d) => !inputs.includes(d)), ...(isPoints(node.tag) ? [] : [node.id])];
  return { ok: true, layer: rebuild(layer, [...g.nodes, el], drawn) };
}

/** An effect added to the chain from Draw to Output (nodes.md, writes): it takes the picture it is given (`inputs`, Draw
 * or an effect), else the one Output shows, so it is put after the last picture; what took that picture, the next
 * effect or Output, takes the new effect instead. */
function addEffect(layer: TsxEl, node: { id: string; tag: string; attrs?: Record<string, string> }, inputs: string[]): Written {
  const g = graphOf(layer);
  const source = pictureOf(layer, g);
  if (source === undefined || !g.output) return refuse(`layer \`${layer.id}\` has no <Draw> and <Output> for <${node.tag}> to go between`);
  const pictures = new Set([source, ...g.effects.map((e) => e.id)]);
  const shown = refsOf(g.output.attrs.in)?.[0] ?? source;
  const from = inputs.length ? inputs : [shown];
  if (from.length !== 1 || !pictures.has(from[0]!))
    return refuse(
      `<${node.tag}> takes exactly one picture: \`${source}\` (${g.draw ? 'the <Draw>' : 'the layer'}) or an effect (${[...pictures].join(', ')}); ${from.join(', ')} given`,
    );
  const after = from[0]!;
  if (isPicture(layer)) {
    // its place is its wire: right after the picture it takes
    const at = after === layer.id ? layer.children.findIndex((c) => c.id === g.effects[0]?.id) : layer.children.findIndex((c) => c.id === after) + 1;
    const children = layer.children.toSpliced(at < 0 ? layer.children.length : at, 0, { id: node.id, tag: node.tag, attrs: { ...node.attrs }, children: [] });
    return { ok: true, layer: { ...layer, children } };
  }
  const el: TsxEl = { id: node.id, tag: node.tag, attrs: { ...node.attrs, in: refOne(after) }, children: [] };
  const children = layer.children.map((c) =>
    (c === g.output || g.effects.includes(c)) && refsOf(c.attrs.in)?.[0] === after ? { ...c, attrs: { ...c.attrs, in: refOne(node.id) } } : c,
  );
  children.splice(children.findIndex((c) => c.id === after) + 1, 0, el);
  return { ok: true, layer: { ...layer, children } };
}

/** order_nodes for an effect: taken out of the chain from Draw to Output (what took it takes what it took) and put
 * back right after `after`, Draw or another effect, which then feeds it. Its values, and a Displace's map, stay. */
export function chainAfter(layer: TsxEl, id: string, after: string): Written {
  const g = graphOf(layer);
  const e = g.effects.find((x) => x.id === id);
  if (!e) return refuse(`\`${id}\` is not an effect of layer \`${layer.id}\``);
  if (after === id) return refuse('an effect does not come after itself');
  if (refsOf(e.attrs.in)?.[0] === after) return refuse(`\`${id}\` already comes after \`${after}\``);
  const { in: _in, ...attrs } = e.attrs;
  return addEffect(dropEffects(layer, new Set([id])), { id, tag: e.tag, attrs }, [after]);
}

/** delete_nodes: the nodes and every reference to them. Refused when a port that takes one would be left short; a node
 * no longer taken by anything goes back into Draw's list, so nothing is left undrawn unsaid. */
export function deleteNodes(layer: TsxEl, ids: string[]): Written {
  // an effect goes out of the chain from Draw to Output, what took it taking what it took
  const fx = new Set(ids.filter((id) => graphOf(layer).effects.some((e) => e.id === id)));
  if (fx.size)
    return deleteNodes(
      dropEffects(layer, fx),
      ids.filter((id) => !fx.has(id)),
    );
  const g = graphOf(layer);
  const gone = new Set(ids);
  for (const id of ids)
    if (!g.nodes.some((n) => n.id === id) && !g.notes.some((n) => n.id === id)) return refuse(`\`${id}\` is not a node of layer \`${layer.id}\``);
  for (const [d, ins] of g.takes) {
    if (gone.has(d)) continue;
    const left = ins.filter((s) => !gone.has(s)).length;
    const k = TAKES[g.nodes.find((n) => n.id === d)!.tag]!;
    if (left < ins.length && left < k.least) return refuse(`\`${d}\` takes ${k.says}; deleting would leave it ${left}`);
  }
  const nodes = g.nodes
    .filter((n) => !gone.has(n.id))
    .map((n) => (takesIn(n.tag) ? { ...n, attrs: { ...n.attrs, in: refList((g.takes.get(n.id) ?? []).filter((s) => !gone.has(s))) } } : n));
  const after = graphOf({ ...layer, children: nodes });
  const freed = [...new Set(ids.flatMap((id) => g.takes.get(id) ?? []))].filter((s) => !gone.has(s) && !takersOf(after, s).length && !g.drawn.includes(s));
  // a note goes with its id; one about a node deleted is about the rest
  const notes = g.notes
    .filter((n) => !gone.has(n.id))
    .map((n) =>
      !namesAny(n)
        ? n
        : about(
            n,
            aboutOf(n).filter((r) => !gone.has(r)),
          ),
    );
  return { ok: true, layer: rebuild(layer, nodes, [...g.drawn.filter((d) => !gone.has(d)), ...freed], notes) };
}

/** The layer without these effects: what took one (the next effect, or Output) takes what it took, so the chain from
 * Draw to Output stays whole; a note about one is about the rest. */
function dropEffects(layer: TsxEl, gone: Set<string>): TsxEl {
  const took = new Map(layer.children.filter((c) => gone.has(c.id)).map((c) => [c.id, refsOf(c.attrs.in)?.[0]]));
  const through = (id: string) => {
    let at: string | undefined = id;
    while (at !== undefined && took.has(at)) at = took.get(at);
    return at;
  };
  const children = layer.children
    .filter((c) => !gone.has(c.id))
    .map((c) => {
      if (isNote(c))
        return namesAny(c)
          ? about(
              c,
              aboutOf(c).filter((r) => !gone.has(r)),
            )
          : c;
      const from = refsOf(c.attrs.in);
      const to = from?.length === 1 && gone.has(from[0]!) ? through(from[0]!) : undefined;
      return to === undefined ? c : { ...c, attrs: { ...c.attrs, in: refOne(to) } };
    });
  return { ...layer, children };
}

/** The attributes that are wires, written only by the wiring edits (link, unlink, Draw's order), never as a value. */
const WIRING = new Set(['id', 'in', 'of', 'map']);

/** set_value: one value of a node or an effect of the layer, as source text (`{120}`, `"#f5a524"`,
 * `{(t) => t * 20}`, a keyframe list), or null to take it away (the node's default then). Its wires are refused: they
 * are written by the edits that keep Draw's list and the order true. */
export function setValue(
  layer: TsxEl,
  id: string,
  attr: string,
  src: string | null,
  /** what a note's `about` or a section's `of` may name: the layer's nodes and effects, or what the composition holds (`editTop`) */
  scope = { names: () => namable(graphOf(layer)), what: `the nodes of layer \`${layer.id}\`` },
): Written {
  const at = layer.children.findIndex((c) => c.id === id && !WIRES.has(c.tag));
  if (at < 0) return refuse(`\`${id}\` is not a node of layer \`${layer.id}\``);
  // a section's `of` is what it holds, not a wire: written as a value, as a note's `about` is
  const own = layer.children[at]!;
  if (WIRING.has(attr) && !(own.tag === 'Section' && attr === 'of')) return refuse(`\`${attr}\` is a wire: link or unlink the nodes`);
  // a name, or a namespaced one (`param:speed`, an Html page's parameter: docs/decisions/html-pages.md)
  if (!/^(?:[A-Za-z_]\w*:)?[A-Za-z_][\w-]*$/.test(attr)) return refuse(`\`${attr}\` is not a value's name`);
  const n = layer.children[at]!;
  const attrs = { ...n.attrs };
  if (src === null) delete attrs[attr];
  else {
    const v = canonValue(src);
    if (!/^(".*"|\{[\s\S]*\})$/.test(v)) return refuse(`a value is written "text" or {expression}; \`${src}\` is neither`);
    attrs[attr] = v;
  }
  const after = { ...n, attrs };
  if (isNote(after) && attr === namesAttr(after.tag)) {
    const why = namesWhy(after, scope.names(), scope.what);
    if (why) return refuse(why);
  }
  const children = layer.children.slice();
  children[at] = after;
  return { ok: true, layer: { ...layer, children } };
}

/** One edit of a layer's nodes, as the Studio, MCP and agents send it. */
export type NodeEdit =
  | { edit: 'value'; node: string; attr: string; value: string | null }
  | { edit: 'add'; node: { id: string; tag: string; attrs?: Record<string, string> }; inputs?: string[] }
  | { edit: 'delete'; nodes: string[] }
  | { edit: 'rename'; node: string; to: string }
  | { edit: 'link' | 'unlink'; from: string; to: string }
  | { edit: 'order'; node: string; at: number }
  | { edit: 'order'; node: string; after: string }
  | { edit: 'drawn'; node: string; drawn: boolean };

/** rename_node: the id, and every reference to it in the layer, in the same write. */
export function renameNode(layer: TsxEl, id: string, to: string): Written {
  const g = graphOf(layer);
  if (!g.nodes.some((n) => n.id === id) && !g.notes.some((n) => n.id === id)) return refuse(`\`${id}\` is not a node of layer \`${layer.id}\``);
  if (layer.children.some((c) => c.id === to)) return refuse(`\`${to}\` is taken in layer \`${layer.id}\``);
  if (!/^[A-Za-z_][\w-]*$/.test(to)) return refuse(`\`${to}\` is not an id: a letter first, then letters, digits, - or _`);
  const swap = (s: string) => (s === id ? to : s);
  const nodes = g.nodes.map((n) => ({
    ...n,
    id: swap(n.id),
    attrs: takesIn(n.tag) ? { ...n.attrs, in: refList((g.takes.get(n.id) ?? []).map(swap)) } : n.attrs,
  }));
  const notes = g.notes.map((n) => {
    const m = { ...n, id: swap(n.id) };
    return !namesAny(n) ? m : about(m, aboutOf(n).map(swap));
  });
  return { ok: true, layer: rebuild(layer, nodes, g.drawn.map(swap), notes, swap) };
}

/** link_nodes: `from` into `to`'s `in`. Refused for the wrong type, a loop, or a port already full (a port that takes
 * exactly one has its input replaced). `from` leaves Draw's list (it is drawn through `to`), and is moved above `to`,
 * with what it takes, when written below it. */
export function linkNodes(layer: TsxEl, from: string, to: string): Written {
  const g = graphOf(layer);
  const s = g.nodes.find((n) => n.id === from);
  const d = g.nodes.find((n) => n.id === to);
  if (!s) return refuse(`\`${from}\` is not a node of layer \`${layer.id}\``);
  if (!d) return refuse(`\`${to}\` is not a node of layer \`${layer.id}\``);
  const k = TAKES[d.tag];
  if (!k) return refuse(`<${d.tag}> \`${to}\` takes no inputs`);
  if (from === to) return refuse('a node does not take itself');
  if (!fits(k, s.tag)) return refuse(`\`${to}\` takes ${takesWhat(k)}; \`${from}\` (<${s.tag}>) is not`);
  if (upstream(g, from).has(to)) return refuse(`\`${from}\` already takes \`${to}\`: the wires would loop`);
  const ins = g.takes.get(to) ?? [];
  if (ins.includes(from)) return refuse(`\`${from}\` is already in \`${to}\``);
  if (ins.length >= k.most) return refuse(`\`${to}\` takes ${k.says}; it has ${ins.length}`);
  const takes = new Map(g.takes).set(to, [...ins, from]);
  const ordered = topo(
    g.nodes.map((n) => (n.id === to ? { ...n, attrs: { ...n.attrs, in: refList([...ins, from]) } } : n)),
    takes,
  );
  if (!ordered) return refuse(`\`${from}\` already takes \`${to}\`: the wires would loop`);
  return {
    ok: true,
    layer: rebuild(
      layer,
      ordered,
      g.drawn.filter((x) => x !== from),
    ),
  };
}

/** unlink_nodes: `from` out of `to`'s `in`. Refused when that leaves the port short; `from`, no longer taken by
 * anything, goes back into Draw's list. */
export function unlinkNodes(layer: TsxEl, from: string, to: string): Written {
  const g = graphOf(layer);
  const ins = g.takes.get(to);
  if (!ins || !ins.includes(from)) return refuse(`\`${to}\` does not take \`${from}\``);
  const k = TAKES[g.nodes.find((n) => n.id === to)!.tag]!;
  if (ins.length - 1 < k.least) return refuse(`\`${to}\` takes ${k.says}; cutting \`${from}\` would leave it ${ins.length - 1}`);
  const nodes = g.nodes.map((n) => (n.id === to ? { ...n, attrs: { ...n.attrs, in: refList(ins.filter((x) => x !== from)) } } : n));
  const still = takersOf(graphOf({ ...layer, children: nodes }), from).length > 0;
  return { ok: true, layer: rebuild(layer, nodes, still || g.drawn.includes(from) ? g.drawn : [...g.drawn, from]) };
}

/** order_nodes on Draw's list: `id` moved to stacking place `at` (0 the bottom). */
export function orderDrawn(layer: TsxEl, id: string, at: number): Written {
  const g = graphOf(layer);
  const i = g.drawn.indexOf(id);
  if (i < 0) return refuse(`\`${id}\` is not in Draw's list`);
  const rest = g.drawn.filter((x) => x !== id);
  const j = Math.max(0, Math.min(rest.length, Math.round(at)));
  return { ok: true, layer: rebuild(layer, g.nodes, [...rest.slice(0, j), id, ...rest.slice(j)]) };
}

/** A node put into Draw's list (at the top of the stacking) or taken out of it, by the person: one out of it and taken
 * by nothing is shown as 未使用. */
export function setDrawn(layer: TsxEl, id: string, drawn: boolean): Written {
  const g = graphOf(layer);
  if (!g.nodes.some((n) => n.id === id)) return refuse(`\`${id}\` is not a node of layer \`${layer.id}\``);
  if (drawn === g.drawn.includes(id)) return refuse(drawn ? `\`${id}\` is already in Draw's list` : `\`${id}\` is not in Draw's list`);
  return { ok: true, layer: rebuild(layer, g.nodes, drawn ? [...g.drawn, id] : g.drawn.filter((x) => x !== id)) };
}

/** The layer as it looks at one of its steps (the Studio's 只看这一步, never written): a node before Draw drawn alone,
 * with none of the effects; Draw or an effect is what Output shows, with the effects after it left out. Particles are
 * drawn only by an `<Instances>`, so they have no picture of their own to show. */
export function lookAt(layer: TsxEl, id: string): Written {
  const g = graphOf(layer);
  const node = g.nodes.find((n) => n.id === id);
  if (node) {
    if (isPoints(node.tag)) return refuse(`\`${id}\` gives particles, which only an <Instances> draws`);
    const draw = { id: g.draw?.id ?? `${layer.id}-draw`, tag: 'Draw', attrs: { in: refList([id]) }, children: [] };
    const out = { ...(g.output ?? { id: `${layer.id}-out`, tag: 'Output', children: [] }), attrs: { in: refOne(draw.id) } };
    return { ok: true, layer: { ...layer, children: [...g.nodes, draw, out] } };
  }
  const at = g.effects.findIndex((e) => e.id === id);
  if (isPicture(layer) && (at >= 0 || id === layer.id)) return { ok: true, layer: dropEffects(layer, new Set(g.effects.slice(at + 1).map((e) => e.id))) };
  if (at < 0 && g.draw?.id !== id) return refuse(`\`${id}\` is not a step of layer \`${layer.id}\``);
  const kept = g.effects.slice(0, at + 1);
  const out = { ...(g.output ?? { id: `${layer.id}-out`, tag: 'Output', children: [] }), attrs: { in: refOne(id) } };
  return { ok: true, layer: { ...layer, children: [...g.nodes, ...(g.draw ? [g.draw] : []), ...kept, out] } };
}

/** What a step looked at shows (`lookAt`): the ids of the layer's children that make its picture then, each node
 * drawn with every node it takes, the effects up to the step, Draw and Output; null when the step is none. The graph
 * dims the rest. */
export function lookShown(layer: TsxEl, id: string): Set<string> | null {
  const w = lookAt(layer, id);
  if (!w.ok) return null;
  const g = graphOf(w.layer);
  const shown = new Set<string>([...g.drawn, ...g.effects.map((e) => e.id)]);
  for (const d of g.drawn) for (const u of upstream(g, d)) shown.add(u);
  for (const n of g.nodes) if (shown.has(n.id)) for (const s of sideOf(n)) shown.add(s);
  if (g.draw) shown.add(g.draw.id);
  if (g.output) shown.add(g.output.id);
  return shown;
}

/** What breaks nodes.md's invariants in a layer, each said as lint says it; `chosen` are the nodes the person took out
 * of Draw's list (unused by choice, N5). Empty when the layer holds. */
export function broken(of: TsxEl, chosen: Set<string> = new Set()): string[] {
  const picture = isPicture(of);
  // its effects run in the order written: nothing in it is wired or says what it shows
  const out = picture ? of.children.filter((c) => WIRES.has(c.tag) || c.attrs.in !== undefined).map((c) => `node-stage: ${c.id}`) : [];
  const layer = wired(of);
  const g = graphOf(of);
  const ids = new Set(g.nodes.map((n) => n.id));
  const at = new Map(layer.children.map((c, i) => [c.id, i]));
  const count = (tag: string) => layer.children.filter((c) => c.tag === tag).length;
  if (!picture && count('Draw') !== 1) out.push('draw-missing');
  if (count('Output') !== 1) out.push('output-missing');
  const source = pictureOf(layer, g);
  if (g.draw && refsOf(g.draw.attrs.in) === null) out.push(`bad-ref: ${g.draw.id}`);
  // Output shows Draw, or the last of a chain of effects from Draw, each written above what takes it
  if (g.output) {
    let r = refsOf(g.output.attrs.in)?.[0];
    let by = g.output.id;
    const seen = new Set<string>();
    for (;;) {
      if (r !== undefined && r === source) {
        if ((at.get(r) ?? -1) > at.get(by)!) out.push(`node-order: ${r} below ${by}`);
        break;
      }
      const e = g.effects.find((x) => x.id === r);
      if (!e || seen.has(e.id)) {
        out.push(`node-type: ${by} takes no picture`);
        break;
      }
      if (at.get(e.id)! > at.get(by)!) out.push(`node-order: ${e.id} below ${by}`);
      seen.add(e.id);
      by = e.id;
      r = refsOf(e.attrs.in)?.[0];
    }
    for (const e of g.effects) if (!seen.has(e.id) && !chosen.has(e.id)) out.push(`unused: ${e.id}`);
  }
  for (const r of g.drawn) if (!ids.has(r)) out.push(`node-missing: Draw names ${r}`); // N1
  for (const n of g.nodes) {
    const ins = g.takes.get(n.id);
    if (!ins) continue;
    const k = TAKES[n.tag]!;
    if (ins.length < k.least || ins.length > k.most) out.push(`node-arity: ${n.id}`); // N3
    for (const s of ins) {
      const m = g.nodes.find((x) => x.id === s);
      if (!m) out.push(`node-missing: ${n.id} names ${s}`); // N1
      else if (!fits(k, m.tag)) out.push(`node-type: ${n.id} takes ${s}`); // N3
      else if (at.get(s)! > at.get(n.id)!) out.push(`node-order: ${s} below ${n.id}`); // N2
    }
    if (upstream(g, n.id).has(n.id)) out.push(`node-cycle: ${n.id}`); // N2
  }
  for (const n of g.nodes) if (stateOf(g, n.id) === 'unused' && !chosen.has(n.id)) out.push(`unused: ${n.id}`); // N5
  for (const n of g.notes) {
    if (n.tag === 'Marker') out.push(`marker-place: ${n.id}`);
    for (const r of aboutOf(n)) if (!namable(g).has(r)) out.push(`${n.tag === 'Section' ? 'section-of' : 'note-about'}: ${n.id} names ${r}`);
  }
  if (g.draw && at.get(g.draw.id)! < Math.max(-1, ...g.nodes.map((n) => at.get(n.id)!))) out.push('node-order: Draw above a node');
  return out;
}

/** With no layer, write_tsx_nodes edits the composition's notes, sections and markers.
 * A drawing from the pen or shape tool adds a new layer, with its own Draw and Output. */
export function editTop(comp: TsxEl, e: NodeEdit): Written {
  const mine = (id: string) => comp.children.find((c) => c.id === id && isNote(c));
  const names = new Set(comp.children.filter((c) => !isNote(c)).map((c) => c.id));
  const aboutOk = (n: TsxEl) => namesWhy(n, names, 'what the composition holds');
  const put = (children: TsxEl[]): Written => ({ ok: true, layer: { ...comp, children } });
  switch (e.edit) {
    case 'add': {
      if (SHAPES.has(e.node.tag)) {
        const tree: TsxTree = { $tsx: 1, tops: [], form: 'value', root: [comp] };
        if (isTrackTree(tree) || comp.children.some((c) => c.tag === 'Track')) return refuse('A path needs a layer composition');
        const taken = idsIn(tree);
        if (taken.has(e.node.id)) return refuse('That layer id is taken');
        const { start, ...attrs } = e.node.attrs ?? {};
        if (attrs.in !== undefined) return refuse(`<${e.node.tag}> takes no inputs`);
        // The selected layer turns about its own origin. Place it at the centre of the
        // drag and draw the primitive there in local coordinates. Keep node animation local.
        const placement: Record<string, string> = start ? { start } : {};
        const centred = e.node.tag !== 'Path' && !attrs.position && !attrs.anchorX && !attrs.anchorY;
        if (centred && attrs.x && attrs.y && valueOf(attrs.x).kind === 'number' && valueOf(attrs.y).kind === 'number') {
          placement.x = attrs.x;
          placement.y = attrs.y;
          delete attrs.x;
          delete attrs.y;
        }
        const layer = newLayer(e.node.id, placement, taken);
        // Frame boxes are indexed by node id even across layers.
        const id = freeId(e.node.tag === 'Path' ? 'outline' : `${layer.id}-shape`, taken.add(layer.id));
        const added = addNode(layer, { tag: e.node.tag, id, attrs }, e.inputs);
        return added.ok ? put([...comp.children, added.layer]) : added;
      }
      if (!NOTES.has(e.node.tag)) return refuse(`straight in the composition this writes a <Note>, a <Section> or a <Marker>, not <${e.node.tag}>`);
      if (comp.children.some((c) => c.id === e.node.id)) return refuse(`\`${e.node.id}\` is taken in the composition`);
      if (e.inputs?.length) return refuse(`a <${e.node.tag}> takes no inputs`);
      const el: TsxEl = { id: e.node.id, tag: e.node.tag, attrs: { ...e.node.attrs }, children: [] };
      const why = aboutOk(el);
      if (why) return refuse(why);
      // just above the first of what it names, so it reads beside it; else last
      const named = new Set(aboutOf(el));
      const at = comp.children.findIndex((c) => named.has(c.id));
      const children = comp.children.slice();
      children.splice(at < 0 ? children.length : at, 0, el);
      return put(children);
    }
    case 'delete': {
      for (const id of e.nodes) if (!mine(id)) return refuse(`\`${id}\` is no note, section or marker of the composition`);
      return put(comp.children.filter((c) => !e.nodes.includes(c.id)));
    }
    case 'rename': {
      if (!mine(e.node)) return refuse(`\`${e.node}\` is no note, section or marker of the composition`);
      if (comp.children.some((c) => c.id === e.to)) return refuse(`\`${e.to}\` is taken in the composition`);
      if (!/^[A-Za-z_][\w-]*$/.test(e.to)) return refuse(`\`${e.to}\` is not an id: a letter first, then letters, digits, - or _`);
      return put(comp.children.map((c) => (c.id === e.node ? { ...c, id: e.to } : c)));
    }
    case 'value': {
      const n = mine(e.node);
      if (!n) return refuse(`\`${e.node}\` is no note, section or marker of the composition`);
      const w = setValue({ ...comp, children: [n] }, n.id, e.attr, e.value, { names: () => names, what: 'what the composition holds' });
      if (!w.ok) return w;
      const after = w.layer.children[0]!;
      const why = aboutOk(after);
      return why ? refuse(why) : put(comp.children.map((c) => (c === n ? after : c)));
    }
    default:
      return refuse(`straight in the composition only notes, sections and markers are written: add, delete, rename or value, not ${e.edit}`);
  }
}

/** The editor's input constraints, indexed by the TSX names the compiler accepts. */
export function graphKinds() {
  return [...new Set([...PATHS, 'Text', ...Object.keys(TAKES), ...POINTS, ...EFFECTS])].map((name) => ({
    name,
    ref: 'node:' + name,
    input: TAKES[name]?.says ?? (EFFECTS.has(name) ? 'one Pixel' : undefined),
    output: isPoints(name) ? 'Points' : isPath(name) ? 'Path' : EFFECTS.has(name) ? 'Pixel' : 'Vector',
  }));
}
