// Compositions written in TSX, read and changed by their layers' nodes (docs/decisions/nodes.md, TB7): the Studio's tab
// column, MCP and agents read one as its tree (read_tsx) and change it one edit a write (write_tsx_nodes), which
// core/node-edits.ts takes or refuses with why. Part of the operation registry (DP6): ops/registry.ts lists these in
// OPERATIONS at their place.
import { tsxOrigin } from './tsx-origin.ts';
import { APPLY_TAKE, PERFORMANCE_KEYS } from './performance-keys.ts';
import { TOOL_PANELS } from './tool-panels.ts';
import type { Operation } from '../operation.ts';
import type { NodeEdit } from '../../core/node-edits.ts';
import type { TsxEdit } from '../../core/tsx-edits.ts';
import type { LibraryRow } from '../../core/library.ts';
import type { FrameEdit } from '../../core/node-places.ts';
import { BRANCH_OPERATIONS } from './branches.ts';
import { CONVERT_PROJECT } from './convert-project.ts';
import { APPLY_LOOK } from './apply-look.ts';
import { CAPTION_OPERATIONS } from './captions.ts';
import { TRACK_CUT_OPERATIONS } from './tsx-cut.ts';
import { applyPresetTo, listPresets, savePreset } from '../tsx-presets.ts';
import { editTsx, placeTsxNodes, prepareTsxAttr, prepareTsxAttrs, readTsx, writeTsxNodes, writeTsxTree } from '../tsx-nodes.ts';
import { tsxCompositions } from '../tsx-files.ts';
import { tsxRow } from '../tsx-list.ts';
import type { Project } from '../project.ts';
import { compileTsx, type TsxSummary } from '../tsx-compile.ts';
import { textToOutline, textToUnits, type TextConversion } from '../../core/text-convert.ts';
import { convertPath } from '../../core/path-convert.ts';
import { refused } from '../../core/error-code.ts';

const AT = {
  type: 'object',
  additionalProperties: { type: 'object', required: ['x', 'y'], properties: { x: { type: 'number' }, y: { type: 'number' } } },
  description: 'Graph boxes by node id after the edit, each at its top left, saved in the same history entry',
};

const VALUE = {
  type: ['string', 'null'],
  description:
    'Source text: "text" or {expression}, e.g. {120}, "#f5a524", {(t) => t * 20}, a keyframe list {[{ at: 0, value: 0 }, …]}; null takes it away (the default then)',
};

/** convert_text: a <Text> as a <Units> over it or an <Outline> around it (core/text-convert.ts), written back. */
function convertText(dir: string, rel: string, element: string, to: TextConversion) {
  const tree = readTsx(dir, rel).tree;
  const w = to === 'units' ? textToUnits(tree, element) : textToOutline(tree, element);
  if (!w.ok) throw refused(w);
  const { ok: _, tree: now, ...made } = w;
  return { ...writeTsxTree(dir, rel, now), ...made };
}

import { graphChange } from '../tsx-graph.ts';

/** What an attribute edit writes that its element's tag does not take (the compiler's unknown-prop on the proposed
 * source, which the file as it is did not have). An attribute taken away, or one the file already had wrong, is not
 * this edit's to refuse. */
async function unknownAttrs(dir: string, rel: string, proposed: string, sets: { element: string; attr: string; value: string | null }[]) {
  const key = (element: string | undefined, param: string | undefined) => `${element}\u0000${param}`;
  const wanted = new Set(sets.filter((s) => s.value !== null).map((s) => key(s.element.split('/').at(-1), s.attr)));
  if (!wanted.size) return [];
  const unknown = (s: TsxSummary) => s.diagnostics.filter((d) => d.code === 'unknown-prop' && wanted.has(key(d.element, d.param)));
  const now = unknown(await compileTsx(dir, rel, proposed));
  if (!now.length) return [];
  const was = new Set(unknown(await compileTsx(dir, rel)).map((d) => key(d.element, d.param)));
  return now.filter((d) => !was.has(key(d.element, d.param)));
}

/** Writes an attribute edit worked out, unless it writes an attribute its element's tag does not take: then it is
 * refused with the compiler's words and the file is left as it was (#1805: `text` on a group used to be written, and
 * the file then failed to compile). */
async function checkedAttrs<T>(
  dir: string,
  rel: string,
  sets: { element: string; attr: string; value: string | null }[],
  plan: { text: string; write: () => T },
): Promise<T> {
  const bad = await unknownAttrs(dir, rel, plan.text, sets);
  if (bad.length) throw new Error(bad.map((d) => `${d.element}.${d.param}: ${d.message}${d.suggestion ? ` (${d.suggestion})` : ''}`).join('; '));
  return plan.write();
}
import { dependencies } from '../../core/tsx-dependencies.ts';
import { fingerprint } from '../../core/fingerprint.ts';
function inspect(dir: string, file: string) {
  const result = readTsx(dir, file);
  return { ...result, dependencies: dependencies(result.tree), fingerprint: fingerprint(result.text) };
}
export const TSX_OPERATIONS: Operation[] = [
  CONVERT_PROJECT,
  ...BRANCH_OPERATIONS,
  ...TRACK_CUT_OPERATIONS,
  ...CAPTION_OPERATIONS,
  APPLY_LOOK,
  {
    name: 'read_tsx',
    fr: 'FR4',
    description:
      "A composition written in TSX (compositions/<name>.tsx) as its tree: each element by id with its tag, its attributes as source text and its children; a <Layer>'s children are its nodes, wired by in/of/map refs. Includes dependencies (exact paths, attributes and ambiguous references), imported definitions, which lines write each element (lines) and where the graph view draws its nodes (places, from compositions/<name>.graph.json; null when it has none) and fingerprint, which set_tsx_attrs and apply_take take as expected. With no path, the project's TSX compositions by path. Read-only.",
    input: { type: 'object', properties: { path: { type: 'string', description: 'compositions/<name>.tsx' } } },
    positional: ['path'],
    run: (ctx, i) =>
      i.path ? { ...inspect(ctx.project.dir, i.path), origin: tsxOrigin(ctx.project, i.path) } : { compositions: tsxCompositions(ctx.project.dir) },
  },
  {
    name: 'write_tsx_nodes',
    fr: 'FR4',
    description:
      "Change one layer's nodes in a composition written in TSX, one edit a call, printed back to the file: value (a node's or an effect's attr, as source text; null takes it away; in, of, map and id are wires, not values), add (a node, with the ids it takes), delete, rename (every ref to it too), link and unlink (a wire from one node to another), order (where a node stands in Draw's list; for an effect, after: the picture it comes after, Draw or another effect, moving it in the chain to Output), drawn (put in or take out of Draw). Adding Blur, Glow, Shadow or Grade to a <Text> layer turns it into a <Layer> with the same id and placement, drawing its editable text as a node. A <Video> or an <Image> takes them too, written in it with no in and no <Output>: they run in the order written, the first on its own picture (order with after moves one, after naming the element itself or another effect); its source, cut, speed and sound stay as they are. A <Note id text about={[ref(..)]}> (read by people and agents, never drawn) and a <Section id title of={[ref(..)]}> (the graph view's titled area around nodes) are added, deleted, renamed or changed like a node, written just above the first node they name, and follow the nodes they name when those are renamed or deleted; a <Marker id at text> (a moment, in seconds) is written straight in the composition, with layer null. An edit that would break the layer (an unused node, a wire to a later node, a kind taking the wrong input) is refused with why, and the file is left as it was. Answers the file's new tree and text.",
    mutates: true,
    input: {
      type: 'object',
      required: ['path', 'layer', 'edit'],
      properties: {
        at: AT,
        path: { type: 'string', description: 'compositions/<name>.tsx' },
        layer: {
          type: ['string', 'null'],
          description:
            'The id of the <Layer> whose nodes change, or of the <Video> or <Image> whose effects do; null for what is written straight in the composition, its notes, sections and markers, or add a Rect, Ellipse, Polygon, Star or Path in a new Layer (node id names the layer, start goes on the layer)',
        },
        edit: {
          type: 'object',
          required: ['edit'],
          properties: {
            edit: { type: 'string', enum: ['value', 'add', 'delete', 'rename', 'link', 'unlink', 'order', 'drawn'] },
            node: { description: 'value, rename, order, drawn: the node id; add: {id, tag, attrs}' },
            attr: { type: 'string', description: 'value: the attribute' },
            value: VALUE,
            inputs: { type: 'array', items: { type: 'string' }, description: 'add: the nodes it takes, in order' },
            nodes: { type: 'array', items: { type: 'string' }, description: 'delete: the nodes' },
            to: { type: 'string', description: 'rename: the new id; link, unlink: the node taking' },
            from: { type: 'string', description: 'link, unlink: the node taken' },
            at: { type: 'integer', minimum: 0, description: "order: its place in Draw's list" },
            after: { type: 'string', description: 'order, for an effect: the picture it comes after (the <Draw> or another effect)' },
            drawn: { type: 'boolean', description: 'drawn: in Draw or not' },
          },
        },
      },
    },
    positional: ['path', 'layer'],
    run: (ctx, i) => writeTsxNodes(ctx.project.dir, i.path, i.layer, i.edit as NodeEdit, i.at),
  },
  {
    name: 'set_tsx_attr',
    fr: 'FR4',
    description:
      'On Video and Image, logPreset selects a camera interpretation id, ocio:<space> of the project\'s colour configuration, or "inherit" (the media default), logEnabled defaults to true, and logStrength is 0–100 (default 100). Key the preset and switch with hold steps, the strength with numeric keys. After the Log node, a colour space transform: cstSource and cstTarget name "working" (default), a camera Log space as code values (an interpretation id) or "ocio:<space>" of the project\'s configuration; cstEnabled defaults to true; cstStrength is 0–100 (default 100) and mixes the untouched and converted picture in linear working light. The layer\'s picture is read as cstSource, converted to cstTarget, and returned to the working space as display values (a Log target looks flat, ready for a <Grade> whose LUT expects it). A camera or ocio: cstSource decodes the file\'s codes in that space in place of the preset, so it is refused beside a camera or ocio: logPreset (cst-double-decode); an ocio: space the project\'s configuration lacks draws the layer without its transform. Key spaces and switch with hold steps. For graph edits pass guard (control for Null declarations or values, mapping, independent for equivalent keys, layout or definition), expected (previous attribute source, null for omitted, definition revision from read_tsx for shared edits), and instance for a shared component. Set or take away one attribute of any element in a composition written in TSX, printed back to the file: what the parameter panel writes. element: its id, or where ids repeat, the ids from the root down joined with / (layers/badge/bar). value: source text, null takes the attribute away. Refused with why, and the file left as it was: no such element or more than one, id (rename it), a layer node\'s in, of or map (link or unlink), a value neither "text" nor {expression}. Answers the file\'s new tree and text, like read_tsx.',
    mutates: true,
    input: {
      type: 'object',
      required: ['path', 'element', 'attr', 'value'],
      properties: {
        path: { type: 'string', description: 'compositions/<name>.tsx' },
        element: { type: 'string', description: 'The element: its id, or its path of ids from the root joined with /' },
        guard: { type: 'string', enum: ['mapping', 'layout', 'definition', 'independent', 'control'] },
        expected: { type: ['string', 'null'] },
        instance: { type: 'string' },
        attr: { type: 'string', description: 'The attribute' },
        value: VALUE,
      },
    },
    positional: ['path', 'element', 'attr'],
    run: (ctx, i) =>
      i.guard
        ? graphChange(ctx.project.dir, i as Parameters<typeof graphChange>[1])
        : checkedAttrs(
            ctx.project.dir,
            i.path,
            [{ element: i.element, attr: i.attr, value: i.value as string | null }],
            prepareTsxAttr(ctx.project.dir, i.path, i.element, i.attr, i.value as string | null),
          ),
  },
  {
    name: 'set_tsx_attrs',
    fr: 'FR4',
    description:
      "Several attributes of a composition written in TSX, of one element or several, set or taken away in one write: what the parameter panel writes when several layers are picked and one shared value is moved. Each item is as set_tsx_attr takes it, applied in order; one refused refuses them all with its why, and the file is left as it was. With expected, refused as well when the file is no longer the one that was read. Answers the file's new tree and text, like read_tsx.",
    mutates: true,
    input: {
      type: 'object',
      required: ['path', 'sets'],
      properties: {
        expected: {
          type: 'string',
          pattern: '^[a-f0-9]{16}$',
          description: 'The fingerprint read_tsx gave for the file these values were worked out from. A file changed since aborts the edit.',
        },
        path: { type: 'string', description: 'compositions/<name>.tsx' },
        sets: {
          type: 'array',
          minItems: 1,
          description: 'The attributes, in order',
          items: {
            type: 'object',
            required: ['element', 'attr', 'value'],
            properties: {
              element: { type: 'string', description: 'The element: its id, or its path of ids from the root joined with /' },
              attr: { type: 'string', description: 'The attribute' },
              value: VALUE,
            },
          },
        },
      },
    },
    positional: ['path'],
    run: (ctx, i) => {
      const sets = i.sets as { element: string; attr: string; value: string | null }[];
      const plan = prepareTsxAttrs(ctx.project.dir, i.path, (_, base) => {
        if (i.expected !== undefined && fingerprint(base) !== i.expected) throw new Error(`${i.path} changed since it was read. Read it again.`);
        return sets;
      });
      return checkedAttrs(ctx.project.dir, i.path, sets, plan);
    },
  },
  {
    name: 'edit_tsx',
    fr: 'FR4',
    description:
      "Change the elements of a composition written in TSX, one edit a call, printed back to the file: attr (one attribute set, or taken away with null), add (an element under a parent, at a place among its children; its id made free from its tag when not given), delete (elements and all they hold), move (an element to another parent or place), rename (an element's id). Elements are named by id, or where ids repeat by the ids from the root joined with / (layers/badge/bar). A layer's nodes are edited with write_tsx_nodes, which keeps their wires; the effects written in a <Video>, an <Image> or an <Audio> have none and run in the order written, so any edit here fits them. Refused with why, and the file left as it was. Answers the file's new tree and text, like read_tsx.",
    mutates: true,
    input: {
      type: 'object',
      required: ['path', 'edit'],
      properties: {
        path: { type: 'string', description: 'compositions/<name>.tsx' },
        edit: {
          type: 'object',
          required: ['edit'],
          properties: {
            edit: { type: 'string', enum: ['attr', 'add', 'delete', 'move', 'rename'] },
            element: { description: 'attr, move, rename: the element; add: {tag, id?, attrs?} (attrs as source text by name)' },
            attr: { type: 'string', description: 'attr: the attribute' },
            value: VALUE,
            parent: { type: 'string', description: 'add: the element it goes under' },
            elements: { type: 'array', items: { type: 'string' }, description: 'delete: the elements' },
            to: { type: 'string', description: 'move: the new parent; rename: the new id' },
            at: { type: 'integer', minimum: 0, description: 'add, move: its place among the children (default: last)' },
          },
        },
      },
    },
    positional: ['path'],
    run: (ctx, i) => editTsx(ctx.project.dir, i.path, i.edit as TsxEdit),
  },
  {
    name: 'convert_path',
    fr: 'FR4',
    description: 'Replace a Rect, Ellipse, Star or Polygon with a Path in place, keeping its id, placement, paint and wires. Geometry must be constant.',
    mutates: true,
    input: {
      type: 'object',
      required: ['path', 'element'],
      properties: {
        path: { type: 'string', description: 'compositions/<name>.tsx' },
        element: { type: 'string', description: 'Shape id or path of ids joined with /' },
      },
    },
    positional: ['path', 'element'],
    run: (ctx, i) => {
      const dir = ctx.project.dir;
      const tree = convertPath(readTsx(dir, i.path).tree, i.element);
      return { ...writeTsxTree(dir, i.path, tree), element: i.element };
    },
  },
  {
    name: 'convert_text',
    fr: 'FR4',
    description:
      "A <Text> of a composition written in TSX turned into nodes, nothing on the frame moving (docs/decisions/text-animators.md §6). to units: the text becomes a <Units> over it, the text's place and time on the <Units>, and its animator's unit values (unitY, unitOpacity, unitScale, unitBlur, unitRotateX, unitWeight) a unit <Text>'s y, opacity, scale, blur, rotateX and weight, each keyed one played its unit's delay later ({ keys, expr: (value, t, p) => valueAt(t - delay) }), so each unit can then take a font, fill or turn of its own. to outline: the text wrapped in an <Outline> filled with its colour, its glyphs one path; its animator is taken away (dropped). Refused with why, the file left as it was: a text with no animator (units), a mask, a turn about the baseline or a scramble (unitMask, unitOriginY, unitGlyph), a unit value written as an expression, or lines shuffled or spread by a custom curve. Answers the file's new tree and text, like read_tsx, and the new elements' ids.",
    mutates: true,
    input: {
      type: 'object',
      required: ['path', 'element', 'to'],
      properties: {
        path: { type: 'string', description: 'compositions/<name>.tsx' },
        element: { type: 'string', description: 'The <Text>: its id, or its path of ids from the root joined with /' },
        to: { type: 'string', enum: ['units', 'outline'], description: 'units: a <Units> over it; outline: an <Outline> around it' },
      },
    },
    positional: ['path', 'element', 'to'],
    run: (ctx, i) => convertText(ctx.project.dir, i.path, i.element, i.to as TextConversion),
  },
  {
    name: 'list_presets',
    fr: 'FR4',
    description:
      "The project's presets (presets/<name>.layer.tsx: one <Layer> saved to reuse and share, its takes={{name: 'Path' | 'Vector' | 'Points' | 'Pixel'}} the ports it needs from the layer it is applied to): each with its ports and what is wrong with it (empty when sound). Given a composition and a layer, also whether each fits it and which nodes each port could take (a <Video> or an <Image> gives one Pixel port, its picture). Read-only.",
    input: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'compositions/<name>.tsx, to say which presets fit its layer' },
        layer: { type: 'string', description: 'The id of the <Layer>, <Video> or <Image> to fit' },
      },
    },
    run: (ctx, i) => ({ presets: listPresets(ctx.project.dir, i.path && i.layer ? { path: i.path, layer: i.layer } : undefined) }),
  },
  {
    name: 'save_preset',
    fr: 'FR4',
    description:
      'Save a layer of a TSX composition as a preset, presets/<name>.layer.tsx: its nodes, effects, notes and frames (not its placement). cut: nodes taken out and made ports of their type, so the preset takes a node of the layer it is applied to in their place (each must be taken by a node, not drawn itself). effects: only its effects, taking the picture of the layer they are applied to (a Pixel port, in); of a <Video> or an <Image> it is always these. Refused with why when the preset would not be sound, or when the name is taken and replace is not set.',
    mutates: true,
    input: {
      type: 'object',
      required: ['path', 'layer', 'name'],
      properties: {
        path: { type: 'string', description: 'compositions/<name>.tsx' },
        layer: { type: 'string', description: 'The id of the <Layer>, <Video> or <Image> to save' },
        name: { type: 'string', description: "The preset's name: its file is presets/<name>.layer.tsx" },
        cut: { type: 'array', items: { type: 'string' }, description: 'Nodes made ports' },
        effects: { type: 'boolean', description: 'Only its effects, taking the picture' },
        replace: { type: 'boolean', description: 'Replace a preset of that name' },
      },
    },
    positional: ['path', 'layer', 'name'],
    run: (ctx, i) =>
      savePreset(ctx.project.dir, i.path, i.layer, i.name, { cut: i.cut as string[] | undefined, effects: i.effects === true, replace: i.replace === true }),
  },
  {
    name: 'apply_preset',
    fr: 'FR4',
    description:
      "Apply a preset to a layer of a TSX composition, one write: its nodes after the layer's, its Draw's list on top of the layer's, its effects after the layer's (taking the picture the layer showed), its notes and frames along; an id the layer has is written free (id-2), and the shader files and components it uses are imported. bind names, for each port the preset takes, the node of the layer it takes (a Pixel port takes the layer's picture, unbound). Refused with why, and nothing written, when the preset is not sound, a port is unbound or bound to a node not of its type, or the layer would break. Answers the file's new tree and text and the ids written anew (renamed).",
    mutates: true,
    input: {
      type: 'object',
      required: ['path', 'layer', 'preset'],
      properties: {
        path: { type: 'string', description: 'compositions/<name>.tsx' },
        layer: { type: 'string', description: 'The id of the <Layer>, <Video> or <Image> it is applied to' },
        preset: { type: 'string', description: "presets/<name>.layer.tsx, or an imported package's, as list_presets names it" },
        bind: { type: 'object', additionalProperties: { type: 'string' }, description: 'For each port, the node of the layer it takes' },
      },
    },
    positional: ['path', 'layer', 'preset'],
    run: (ctx, i) => applyPresetTo(ctx.project.dir, i.path, i.layer, i.preset, (i.bind as Record<string, string> | undefined) ?? {}),
  },
  {
    name: 'place_nodes',
    fr: 'FR4',
    description:
      "Where the graph view draws a TSX composition's nodes, in compositions/<name>.graph.json only (no frame of the picture changes): boxes put at x, y (at, by node id; only the layer's own nodes), and a frame drawn around boxes, moved with the boxes in it, resized, renamed or deleted (frame). Answers the composition's new places.",
    mutates: true,
    input: {
      type: 'object',
      required: ['path', 'layer'],
      properties: {
        path: { type: 'string', description: 'compositions/<name>.tsx' },
        layer: {
          type: ['string', 'null'],
          description: "The id of the <Layer> whose boxes move, or null for the composition's own graph (its layers' boxes, notes, sections and markers)",
        },
        at: AT,
        frame: {
          type: ['object', 'array'],
          description:
            'One frame edit, or a list of them applied in turn after at: {add: {id, x, y, w, h, title}}, {move: id, dx, dy} (the boxes in it move too), {resize: id, w, h, x?, y?} (x, y: its new top left, when sized from the top or the left), {rename: id, title} or {remove: id}',
        },
      },
    },
    positional: ['path', 'layer'],
    run: (ctx, i) =>
      placeTsxNodes(ctx.project.dir, i.path, i.layer as string | null, {
        at: i.at as Record<string, { x: number; y: number }> | undefined,
        frame: i.frame as FrameEdit | undefined,
      }),
  },
  PERFORMANCE_KEYS,
  APPLY_TAKE,
  ...TOOL_PANELS,
];

/** The library's rows for compositions written in TSX, by their file: opened in a TSX tab, read and edited by their
 * layers' nodes. */
export function tsxRows(project: Project, folderOf: (name: string) => string, judged: (name: string) => { good: number; bad: number }): LibraryRow[] {
  return tsxCompositions(project.dir).map((path) => {
    const name = path.slice('compositions/'.length, -'.tsx'.length);
    return {
      kind: 'composition',
      name,
      ...tsxRow(project, name),
      tsx: path,
      folder: folderOf(name),
      tags: [],
      ...judged(name),
    };
  });
}
