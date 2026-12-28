// Which text a double click on the frame edits in place (docs/decisions/feedback.md#picking-on-the-frame, #1720), as
// After Effects edits a text layer where it is drawn: of what the double click picked or went into, the `text` of a
// `<Text>` (on its own, or a node of a `<Layer>`), or, for a component placed in the composition, the string input its
// text is drawn from. Anything else (a group, a picture, a text worked out by an expression) is not edited here and the
// double click does what it did before. Pure: the preview (studio/features/text-edit.tsx) asks it with the stage's
// `pick` answer.
import { findElement } from './tsx-attr.ts';
import { instanceAttrs } from './tsx-inputs.ts';
import { valueOf, type Stop } from './tsx-values.ts';
import { fpsOf, type TsxEl, type TsxTree } from './tsx-tree.ts';

/** A text edited in place: where its value is written (the tab column's address: `layer` is the `<Layer>` holding the
 * node, '' for an element of the composition; `node` its id; `attr` the attribute), what it says now, and its
 * keyframes when it has them (an edit then sets the keyframe at the playhead). */
export type TextAt = { layer: string; node: string; attr: string; text: string; stops?: Stop[]; frames?: number };

/** Why a text that was double clicked cannot be edited in place: said to the person instead of doing nothing. */
export type TextRefused = { why: 'expression' | 'component' };

const INPUT = /^\{\s*([A-Za-z_$][\w$]*)\s*\}$/;

/** A text's value as written: literal text or keyframes of text; an expression or anything else is refused. */
function written(src: string | undefined, fps: number): Pick<TextAt, 'text' | 'stops' | 'frames'> | null {
  if (src === undefined) return { text: '' };
  const v = valueOf(src, fps);
  if (v.kind === 'text') return { text: v.text };
  // a colour-looking text ("#ff0000") is still the words it says
  if (v.kind === 'color') return { text: v.color };
  if (v.kind === 'keys' && !v.numeric) return { text: String(v.stops[0]?.value ?? ''), stops: v.stops, ...(v.frames ? { frames: v.frames } : {}) };
  return null;
}

/** The descendant of `root` (or `root` itself) with this id. */
function within(root: TsxEl, id: string): TsxEl | undefined {
  if (root.id === id) return root;
  for (const c of root.children) {
    const hit = within(c, id);
    if (hit) return hit;
  }
  return undefined;
}

/**
 * The text a double click edits. `ids`: what is drawn under the point, innermost first (the stage's `Under.ids`);
 * `target`: the element the double click picked or went into, one of them. Null when the target is not a text: the
 * double click keeps its other meanings.
 */
export function textAt(tree: TsxTree, ids: readonly string[], target: string): TextAt | TextRefused | null {
  const i = ids.indexOf(target);
  if (i < 0) return null;
  const found = findElement(tree, target);
  if ('why' in found) return null;
  const el = found.el;
  const fps = fpsOf(tree);
  const inner = ids.slice(0, i);
  if (el.tag === 'Text') {
    const v = written(el.attrs.text, fps);
    if (!v) return { why: 'expression' };
    // a node of a layer is addressed through its layer, as the tab column writes it (tsx-nodes.tsx ValueRow)
    const layer = found.parent === 'Layer' ? (found.path.at(-2) ?? '') : '';
    return { layer, node: el.id, attr: 'text', ...v };
  }
  // a layer whose text node was drawn there: that node
  if (el.tag === 'Layer') {
    const node = el.children.find((c) => c.tag === 'Text' && inner.includes(c.id));
    if (!node) return null;
    const v = written(node.attrs.text, fps);
    if (!v) return { why: 'expression' };
    return { layer: el.id, node: node.id, attr: 'text', ...v };
  }
  // a component placed here: the string input the text drawn there is made from
  const def = tree.definitions?.[el.tag];
  if (!def) return null;
  for (const id of inner) {
    const drawn = within(def.root, id);
    if (drawn?.tag !== 'Text') continue;
    const name = INPUT.exec(drawn.attrs.text ?? '')?.[1];
    if (!name || def.inputs[name]?.type !== 'string') return { why: 'component' };
    const v = written(instanceAttrs(el, tree)[name], fps);
    if (!v) return { why: 'expression' };
    return { layer: '', node: el.id, attr: name, ...v };
  }
  return null;
}
