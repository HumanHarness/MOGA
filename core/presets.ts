// A layer's graph saved to reuse and share (docs/decisions/tsx-format.md, presets; graph-view.md): one `<Layer>` in
// a file of its own, `presets/<name>.layer.tsx`, whose `takes` declares what it needs from the layer it is applied to,
// each a port with its type: `takes={{in: 'Pixel', shape: 'Path'}}`. Inside, a port is named as a node is,
// `ref("shape")`. Applying it to a layer binds each port (a Pixel port to the picture the layer shows; any other to a
// node of the layer of its type), writes the preset's nodes, effects, notes and sections into the layer, ids kept free,
// and refuses with why what would break the layer. Whether a preset is sound is whether it applies to a layer made
// to stand in for its ports. Pure: nothing here reads or writes a file.
import {
  aboutOf,
  broken,
  graphOf,
  isEffect,
  isNote,
  isPath,
  isPoints,
  namesAttr,
  newLayer,
  pictureOf,
  refList,
  refOne,
  refsOf,
  wired,
  type Written,
} from './node-edits.ts';
import { isPicture, type TsxEl } from './tsx-tree.ts';

/** What a port takes: a Path (a shape or a path operation), a Vector (anything drawn), particles, or a picture. */
export type PortType = 'Path' | 'Vector' | 'Points' | 'Pixel';
const TYPES: PortType[] = ['Path', 'Vector', 'Points', 'Pixel'];
/** A node that stands in for a port of each type while a preset is checked. */
const STAND_IN: Record<Exclude<PortType, 'Pixel'>, TsxEl> = {
  Path: { id: '', tag: 'Rect', attrs: { w: '{10}', h: '{10}', fill: '"#000"' }, children: [] },
  Vector: { id: '', tag: 'Text', attrs: { text: '"a"' }, children: [] },
  Points: { id: '', tag: 'Emitter', attrs: {}, children: [] },
};

/** Whether a node of kind `tag` fits a port of `type`. */
export const fitsPort = (type: PortType, tag: string) =>
  type === 'Path' ? isPath(tag) : type === 'Points' ? isPoints(tag) : type === 'Vector' ? !isPoints(tag) : false;

/** A preset's ports, by name, from its `takes` (none when it has none); why, when `takes` is written another way. */
export function takesOf(preset: TsxEl): { ports: Record<string, PortType> } | { why: string } {
  const src = preset.attrs.takes;
  if (src === undefined) return { ports: {} };
  const m = /^\{\{([\s\S]*)\}\}$/.exec(src.trim());
  const shape = `\`takes\` is written {{name: 'Type'}}, a type of ${TYPES.join(', ')}`;
  if (!m) return { why: shape };
  const ports: Record<string, PortType> = {};
  for (const part of m[1]!
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean)) {
    const p = /^([A-Za-z_][\w-]*)\s*:\s*(?:'([^']*)'|"([^"]*)")$/.exec(part);
    if (!p) return { why: shape };
    const type = (p[2] ?? p[3]) as PortType;
    if (!TYPES.includes(type)) return { why: `port \`${p[1]}\` takes ${type}; a port takes ${TYPES.join(', ')}` };
    if (p[1]! in ports) return { why: `port \`${p[1]}\` is declared twice` };
    ports[p[1]!] = type;
  }
  if (Object.values(ports).filter((t) => t === 'Pixel').length > 1) return { why: 'a preset takes one picture at most: one Pixel port' };
  return { ports };
}

/** `ref("x")` in an attribute's source with x named anew; the rest of the text as it is. */
const renameRefs = (src: string, to: (id: string) => string) =>
  src.replace(/ref\(\s*(["'])([^"']*)\1\s*\)/g, (_, q: string, id: string) => `ref(${q}${to(id)}${q})`);

/** The first id free in `taken`: `id`, else `id-2`, `id-3`… */
function free(id: string, taken: Set<string>): string {
  if (!taken.has(id)) return id;
  let k = 2;
  while (taken.has(`${id}-${k}`)) k++;
  return `${id}-${k}`;
}

/** Whether a preset draws something of its own beside its effects: a video or an image, which is one picture, cannot
 * hold it. */
const draws = (preset: TsxEl) => graphOf(preset).nodes.length > 0;

/** What a preset needs of a layer to apply to it: for each port, the nodes of the layer that fit it (a Pixel port: the
 * picture the layer shows, named by its Output's id, or a video's or an image's by the layer's). It applies when every port has one. */
export function presetFits(preset: TsxEl, layer: TsxEl): { fits: boolean; ports: Record<string, { type: PortType; candidates: string[] }> } | { why: string } {
  const t = takesOf(preset);
  if ('why' in t) return t;
  const g = graphOf(layer);
  const ports: Record<string, { type: PortType; candidates: string[] }> = {};
  const picture = isPicture(layer) ? [layer.id] : g.output ? [g.output.id] : [];
  for (const [name, type] of Object.entries(t.ports))
    ports[name] = { type, candidates: type === 'Pixel' ? picture : g.nodes.filter((n) => fitsPort(type, n.tag)).map((n) => n.id) };
  return { fits: Object.values(ports).every((p) => p.candidates.length > 0) && !(isPicture(layer) && draws(preset)), ports };
}

/** What applying wrote besides the layer: each of the preset's ids as it is now called in the layer. */
export type Applied = Written & { renamed?: Record<string, string> };

/** The preset written into the layer: each port bound (`bind`, by port name, to a node of the layer that fits it; a
 * Pixel port to the picture the layer shows), the preset's nodes after the layer's, its Draw's list stacked on top of
 * the layer's, its effects after the layer's, taking the picture the layer showed where they took the preset's Draw or
 * its Pixel port (the layer then shows what the preset's Output shows), its notes and sections with them. A node bound to a port is taken by the preset and leaves Draw's list. An id
 * the layer already has is written free (`id-2`). Refused, with why, when a port is unbound or bound to what does not
 * fit, or when the layer would break; the layer is then unchanged. */
export function applyPreset(of: TsxEl, preset: TsxEl, bind: Record<string, string> = {}): Applied {
  const t = takesOf(preset);
  if ('why' in t) return { ok: false, why: t.why };
  const layer = wired(of);
  const g = graphOf(of);
  const pixels = isPicture(layer);
  if (!g.output || !(pixels || g.draw)) return { ok: false, why: `layer \`${layer.id}\` has no Draw and Output to take a preset` };
  if (pixels && draws(preset))
    return { ok: false, why: `\`${layer.id}\` (<${layer.tag}>) is a picture: it takes effects, and this preset draws \`${graphOf(preset).nodes[0]!.id}\`` };
  const picture = refsOf(g.output.attrs.in)?.[0];
  const to = new Map<string, string>();
  const bound = new Set<string>();
  for (const [name, type] of Object.entries(t.ports)) {
    if (type === 'Pixel') {
      if (!picture) return { ok: false, why: `layer \`${layer.id}\`'s Output shows no picture for port \`${name}\`` };
      to.set(name, picture);
      continue;
    }
    const id = bind[name];
    if (id === undefined) return { ok: false, why: `port \`${name}\` takes a ${type}: name the node of layer \`${layer.id}\` it takes` };
    const n = g.nodes.find((x) => x.id === id);
    if (!n) return { ok: false, why: `\`${id}\` is not a node of layer \`${layer.id}\`` };
    if (!fitsPort(type, n.tag)) return { ok: false, why: `port \`${name}\` takes a ${type}; \`${id}\` (<${n.tag}>) is not` };
    to.set(name, id);
    bound.add(id);
  }
  // the preset's own ids, free in the layer
  const taken = new Set([...of.children.map((c) => c.id), layer.id]);
  const renamed: Record<string, string> = {};
  for (const c of preset.children) {
    // the preset's Draw and Output are the layer's own once applied: they are never written
    if (c.tag === 'Draw' || c.tag === 'Output') continue;
    if (to.has(c.id)) return { ok: false, why: `\`${c.id}\` is both a port and an element of the preset` };
    const id = free(c.id, taken);
    taken.add(id);
    to.set(c.id, id);
    if (id !== c.id) renamed[c.id] = id;
  }
  // the preset's Draw is the layer's own once applied: an effect of the preset taking it takes the picture the layer
  // shows, so the preset's effects continue the layer's
  const ownDraw = preset.children.find((c) => c.tag === 'Draw');
  if (ownDraw && picture) to.set(ownDraw.id, picture);
  const name = (id: string) => to.get(id) ?? id;
  const moved = preset.children.map((c) => ({
    ...c,
    id: name(c.id),
    attrs: Object.fromEntries(Object.entries(c.attrs).map(([k, v]) => [k, renameRefs(v, name)])),
  }));
  const pDraw = moved.find((c) => c.tag === 'Draw');
  const pOut = moved.find((c) => c.tag === 'Output');
  // each note or section goes where what follows it in the preset goes: with the nodes, or with the effects
  const pNodes: TsxEl[] = [];
  const pEffects: TsxEl[] = [];
  let held: TsxEl[] = [];
  for (const c of moved) {
    if (isNote(c)) held.push(c);
    else if (c.tag !== 'Draw' && c.tag !== 'Output') {
      (isEffect(c) ? pEffects : pNodes).push(...held, c);
      held = [];
    }
  }
  pNodes.push(...held);
  const drawn = [...g.drawn.filter((d) => !bound.has(d)), ...((pDraw && refsOf(pDraw.attrs.in)) ?? [])];
  const children: TsxEl[] = [];
  // the layer shows what the preset's Output shows when that is one of its effects
  const shows = pOut ? refsOf(pOut.attrs.in)?.[0] : undefined;
  for (const c of layer.children) {
    if (c === g.draw) children.push(...pNodes, { ...c, attrs: { ...c.attrs, in: refList(drawn) } });
    else if (c.id === g.output.id) {
      children.push(...pEffects);
      children.push(shows && pEffects.some((e) => e.id === shows) ? { ...c, attrs: { ...c.attrs, in: refOne(shows) } } : c);
    } else children.push(c);
  }
  const after: TsxEl = pixels ? { ...of, children: [...of.children, ...inOrder([...pEffects, ...pNodes], shows)] } : { ...layer, children };
  const before = new Set(broken(of));
  const wrong = broken(after).filter((b) => !before.has(b));
  if (wrong.length) return { ok: false, why: `the preset would break layer \`${layer.id}\`: ${wrong.join('; ')}` };
  return { ok: true, layer: after, ...(Object.keys(renamed).length ? { renamed } : {}) };
}

/** A preset's effects, notes and sections as a video or an image holds them, which has no wires: the effects that lead to
 * `shows`, in the order they run. */
function inOrder(els: TsxEl[], shows: string | undefined): TsxEl[] {
  const run = new Set<string>();
  for (let e = els.find((x) => x.id === shows); e && !run.has(e.id); ) {
    run.add(e.id);
    const from: string | undefined = refsOf(e.attrs.in)?.[0];
    e = els.find((x) => x.id === from);
  }
  return els.flatMap((e) => {
    if (isNote(e)) return [e];
    const { in: _in, ...attrs } = e.attrs;
    return run.has(e.id) ? [{ ...e, attrs }] : [];
  });
}

/** Why a preset is not sound, each said as lint says it: its `takes`, a port named as one of its elements, a port
 * nothing takes, or anything that would break a layer it is applied to (tried on a layer standing in for its ports).
 * Empty when it is sound. */
export function presetBroken(preset: TsxEl): string[] {
  const s = standIn(preset);
  return 'layer' in s ? [] : s.problems;
}

/** The preset applied to a layer made to stand in for what it takes, as a composition would hold it; what is wrong with
 * it when it cannot be. */
export function standIn(preset: TsxEl): { layer: TsxEl } | { problems: string[] } {
  if (preset.tag !== 'Layer') return { problems: [`preset-root: a preset is one <Layer>, not <${preset.tag}>`] };
  const t = takesOf(preset);
  if ('why' in t) return { problems: [`preset-takes: ${t.why}`] };
  const out: string[] = [];
  const ids = new Set(preset.children.map((c) => c.id));
  for (const p of Object.keys(t.ports)) if (ids.has(p)) out.push(`preset-port: \`${p}\` is both a port and an element`);
  if (out.length) return { problems: out };
  // a port nothing in the preset takes is declared for nothing (a note or a section naming it takes nothing)
  const named = new Set(
    preset.children
      .filter((c) => !isNote(c))
      .flatMap((c) => Object.values(c.attrs).flatMap((v) => [...v.matchAll(/ref\(\s*["']([^"']*)["']\s*\)/g)].map((m) => m[1]!))),
  );
  for (const p of Object.keys(t.ports)) if (!named.has(p)) out.push(`preset-port: nothing takes port \`${p}\``);
  if (out.length) return { problems: out };
  // a layer to stand in: a shape drawn (the picture), and a node of each port's type, drawn unless particles
  const stands: TsxEl[] = [{ ...STAND_IN.Path, id: 'picture' }];
  const bind: Record<string, string> = {};
  for (const [name, type] of Object.entries(t.ports))
    if (type !== 'Pixel') {
      bind[name] = `port-${name}`;
      stands.push({ ...STAND_IN[type], id: bind[name] });
    }
  const base = newLayer('stand-in');
  const stand: TsxEl = {
    ...base,
    children: [
      ...stands,
      ...base.children.map((c) => (c.tag === 'Draw' ? { ...c, attrs: { in: refList(stands.filter((n) => !isPoints(n.tag)).map((n) => n.id)) } } : c)),
    ],
  };
  const a = applyPreset(stand, preset, bind);
  return a.ok ? { layer: a.layer } : { problems: [`preset-apply: ${a.why}`] };
}

/** The port type a node of kind `tag` stands for when it is cut out of a layer saved as a preset. */
const portOf = (tag: string): PortType => (isPath(tag) ? 'Path' : isPoints(tag) ? 'Points' : 'Vector');

/** A layer saved as a preset named `name`: its graph (its nodes, effects, notes and sections, Draw and Output; none of
 * its own placement, which belongs to where it is applied), with `cut` nodes taken out and made ports of their type,
 * so what took them takes the node bound there; or, with `effects`, only its effects and the notes beside them, its
 * picture made the port `in` (Pixel). A video or an image is one picture, so its effects are all there is to save. Refused, with why, when the preset would not be sound. */
export function presetFromLayer(
  of: TsxEl,
  name: string,
  how: { cut?: string[]; effects?: boolean } = {},
): { ok: true; preset: TsxEl } | { ok: false; why: string } {
  const layer = wired(of);
  const g = graphOf(of);
  const ports: Record<string, PortType> = {};
  let children = layer.children;
  if (how.effects || isPicture(layer)) {
    if (!g.effects.length) return { ok: false, why: `layer \`${layer.id}\` has no effects to save` };
    if (how.cut?.length) return { ok: false, why: 'a preset of effects takes the picture alone: nothing is cut' };
    const draw = pictureOf(of, g);
    // the effects and the notes just above them; the first effect takes the picture
    const kept: TsxEl[] = [];
    let held: TsxEl[] = [];
    for (const c of children) {
      if (isNote(c)) held.push(c);
      else {
        if (isEffect(c) || c.tag === 'Output') kept.push(...held, c);
        held = [];
      }
    }
    ports.in = 'Pixel';
    children = kept.map((c) =>
      draw && (c.attrs.in ?? '').includes(draw) ? { ...c, attrs: { ...c.attrs, in: renameRefs(c.attrs.in!, (id) => (id === draw ? 'in' : id)) } } : c,
    );
  }
  for (const id of how.cut ?? []) {
    const n = g.nodes.find((x) => x.id === id);
    if (!n) return { ok: false, why: `\`${id}\` is not a node of layer \`${layer.id}\`` };
    if (g.drawn.includes(id)) return { ok: false, why: `\`${id}\` is drawn by the layer itself; a port is a node something in the preset takes` };
    ports[id] = portOf(n.tag);
    // a note or a section naming the node names the rest: the node is no longer in the preset
    children = children
      .filter((c) => c.id !== id)
      .map((c) => {
        if (!isNote(c) || !aboutOf(c).includes(id)) return c;
        const left = aboutOf(c).filter((r) => r !== id);
        const k = namesAttr(c.tag);
        const attrs = { ...c.attrs };
        if (left.length || c.tag === 'Section') attrs[k] = left.length === 1 && c.tag !== 'Section' ? refOne(left[0]!) : refList(left);
        else delete attrs[k];
        return { ...c, attrs };
      });
  }
  const takes: Record<string, string> = Object.keys(ports).length
    ? {
        takes: `{{${Object.entries(ports)
          .map(([k, v]) => `${k}: '${v}'`)
          .join(', ')}}}`,
      }
    : {};
  const preset: TsxEl = { id: name, tag: 'Layer', attrs: takes, children };
  const bad = presetBroken(preset);
  return bad.length ? { ok: false, why: bad.join('; ') } : { ok: true, preset };
}
