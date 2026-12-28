// A text edited where it is drawn (#1720): a double click on a text in the preview opens a field on the frame, beside
// the text's box, holding what it says, as After Effects turns a text layer into a caret where it is drawn. Each key
// typed is tuned on the stage, so the frame shows the words as the engine sets them while they are typed; ⌘/Ctrl+Enter
// or a click elsewhere writes them once (one change in the history, as the tab column's field writes it: held-tsx.ts),
// Escape lets them go. What the double click names comes from core/tsx-text.ts: a `<Text>`'s text, a layer's text node,
// or the string input a placed component draws its text from; a text worked out by an expression is not edited here,
// and the field says why instead.
import { cleanup, computed, Text, untracked, View } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { landed } from '../../core/pick-under.ts';
import { textAt, type TextAt } from '../../core/tsx-text.ts';
import { findElement } from '../../core/tsx-attr.ts';
import { windowOf } from '../../core/tsx-time.ts';
import { attributeOffset } from '../../core/tool-bindings.ts';
import { keyAt, sourceOf, valueOf, type Stop } from '../../core/tsx-values.ts';
import type { Region } from '../api';
import { playhead, playing } from '../store';
import { scoped } from '../scope';
import { TextField } from '../ui/field';
import { shown } from '../shortcuts';
import type { Picked } from './geometry-queries';
import { held } from './held-stage';
import { holdTsx, setTsx, tsxHeld, type TsxValueAt } from './held-tsx';
import { viewOnlyNow } from './read-only';
import { tsxFps, tsxOpen } from './tsx-open';
import { frameOwner, inThisWindow } from './frame-owner';

/** What the field holds, for the composition (`path`) it was opened on. */
type Editing = { path: string; box: Region } & ({ at: TsxValueAt; text: string } | { why: 'expression' | 'component' });

/** The text being edited on the frame, or why the one double clicked cannot be, while that is shown. */
export const textEdit = scoped<Editing | null>(null);

/** The words a text's keyframes show at `t` (seconds from where they start): text does not blend, it holds. */
function textAtTime(stops: readonly Stop[], t: number): string {
  let v = stops[0]?.value ?? '';
  for (const s of stops) if (s.at <= t + 1e-6) v = s.value;
  return String(v);
}

/** Where its keyframes' times start, in the composition's time: the layer's window for a layer node, otherwise where
 * the attribute's element is placed (as the tab column reads them, tsx-keys.ts tsxParams). */
function offsetOf(text: TextAt): number {
  const tree = untracked(tsxOpen)?.tree;
  if (!tree) return 0;
  if (!text.layer) return attributeOffset(tree, text.node);
  const at = findElement(tree, text.layer);
  if ('why' in at) return 0;
  const span = windowOf(tree, at.path);
  return 'start' in span ? span.start : 0;
}

/** The text as a held value (held-tsx.ts): what the file says, and the words written back as source; with keyframes,
 * the keyframe at the playhead (set where there is one, added where there is none), as the tab column's field sets it. */
function heldText(text: TextAt): TsxValueAt {
  const offset = text.stops ? offsetOf(text) : 0;
  const local = () => untracked(playhead) - offset;
  return {
    layer: text.layer,
    node: text.node,
    attr: text.attr,
    read: (src) => {
      if (src === undefined) return '';
      const v = valueOf(src, tsxFps());
      return v.kind === 'text' ? v.text : v.kind === 'color' ? v.color : v.kind === 'keys' && !v.numeric ? textAtTime(v.stops, local()) : undefined;
    },
    source: (words) =>
      text.stops
        ? sourceOf({ kind: 'keys', stops: keyAt(text.stops, local(), String(words)), numeric: false, frames: text.frames })
        : sourceOf({ kind: 'text', text: String(words) }),
  };
}

/**
 * A double click on the frame, on what it picked or went into (`target`): when that is a text of the composition in
 * TSX open in front, start editing it there and answer true, so the double click does nothing else. A text that
 * cannot be edited here answers true too, and says why.
 */
export function editTextAt(answer: Picked, target: { layer: string; box: Region }): boolean {
  const open = tsxOpen();
  if (!open || viewOnlyNow() || !answer.under) return false;
  const tree = open.tree;
  const ids = landed(answer.under)?.ids ?? [];
  const text = textAt(tree, ids, target.layer);
  if (!text) return false;
  if ('why' in text) {
    finishTextEdit();
    textEdit.set({ path: open.path, why: text.why, box: target.box });
    return true;
  }
  playing.set(false);
  const at = heldText(text);
  const words = text.stops ? String(at.read(sourceOf({ kind: 'keys', stops: text.stops, numeric: false, frames: text.frames }))) : text.text;
  finishTextEdit();
  textEdit.set({ path: open.path, at, box: target.box, text: words });
  // the field is the frame's until it closes: a camera pan or wheel, a press, another composition to the front
  // finishes it first, so its words are written before anything else is (frame-gesture.ts, formal/frame-gesture)
  frameOwner().field(inThisWindow((how) => (how === 'commit' ? finishTextEdit() : cancelTextEdit())));
  return true;
}

/** Write what was typed (once, when it changed) and close the field. The write edits the file open in front
 * (editTsx), so with another composition there now the words are let go instead, as when the frame goes: written there
 * they would land on its element of the same id (formal/text-edit, OwnFile). */
export function finishTextEdit() {
  const e = untracked(textEdit);
  if (!e) return;
  frameOwner().fieldDone();
  if (e.path !== untracked(tsxOpen)?.path) return cancelTextEdit();
  textEdit.set(null);
  if ('at' in e) void setTsx(e.at, e.text);
}

/** Let what was typed go: the stage shows the file's text again. */
export function cancelTextEdit() {
  const e = untracked(textEdit);
  if (!e) return;
  frameOwner().fieldDone();
  textEdit.set(null);
  if ('at' in e) held().cancel(tsxHeld(e.at).key);
}

/** The gap between the text's box and the field. */
const GAP = 8;
/** The field's least width, so a short word still has room to be typed over. */
const MIN_W = 240;
/** Room the field takes below the box before it goes above it instead. */
const ROOM = 132;

/** The field over the frame, beside the box of the text being edited. `k`: frame pixels to the canvas's. */
export function TextEditor(props: { k: number; width: number; height: number }) {
  // the frame gone (another tab, the panel closed): what was typed is let go; with another composition in front and
  // the frame kept, the field hides and finishTextEdit lets it go on the next press or blur
  cleanup(cancelTextEdit);
  // shown only over the composition it was opened on
  const editing = computed(() => {
    const e = textEdit();
    return e && e.path === tsxOpen()?.path ? e : null;
  });
  const place = computed(() => {
    const e = editing();
    if (!e) return null;
    const k = props.k;
    const w = Math.min(Math.max(e.box.w * k, MIN_W), props.width);
    const left = Math.min(Math.max(0, e.box.x * k), Math.max(0, props.width - w));
    const below = (e.box.y + e.box.h) * k + GAP;
    const top = below + ROOM <= props.height ? below : Math.max(0, e.box.y * k - GAP - ROOM);
    return { left, top, width: w };
  });
  return (
    <If when={editing()}>
      {(e) => (
        <View
          class="absolute gap-(--space-1) rounded-(--radius-lg) bg-surface-container-high p-(--space-2) shadow-lg"
          style={{ ...place()! }}
          // a press inside the field is the field's, never a pick on the frame under it
          onStartShouldSetResponder={() => true}
          testID="text-edit"
        >
          <If
            when={'at' in e() ? (e() as Extract<Editing, { at: TsxValueAt }>) : null}
            else={
              <Text
                class="px-(--space-2) py-(--space-1) text-(length:--type-body-small) leading-(--type-body-small-line) text-foreground"
                testID="text-edit-why"
              >
                {tr(`preview.text_edit_${(e() as Extract<Editing, { why: string }>).why}`)}
              </Text>
            }
          >
            {(editing) => (
              <>
                <TextField
                  value={editing().text}
                  onChange={(words) => {
                    textEdit.set({ ...editing(), text: words });
                    holdTsx(editing().at, words);
                  }}
                  multiline
                  sendKey="mod-enter"
                  onSubmit={finishTextEdit}
                  onEscape={cancelTextEdit}
                  onBlur={finishTextEdit}
                  autoFocus
                  selectTextOnFocus
                  label={tr('preview.text_edit')}
                  testID="text-edit-field"
                />
                <Text class="px-(--space-2) text-(length:--type-label-small) leading-(--type-label-small-line) text-muted-foreground">
                  {tr('preview.text_edit_keys', { done: shown('mod+enter') ?? '⌘↩' })}
                </Text>
              </>
            )}
          </If>
        </View>
      )}
    </If>
  );
}
