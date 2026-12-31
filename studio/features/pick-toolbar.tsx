import { previewFormat } from './preview-format';
// A pick shows a small toolbar (docs/decisions/feedback.md#pick-toolbar): the actions of that pick and then 批注 (C)
// and 引用 (⇧C). Elements: hide, focus, centre on the frame; keyframes: ease, 曲线, copy, delete; a stretch of time alone: loop.
// Nothing else opens on a pick: 批注 opens the words (selection-toolbar.tsx) on what is picked, 引用 puts it in the
// chat's composer. Picked on the frame, it sits under the picked box (over it when there is no room below), never over
// a handle, and keeps out of the way while the box is moved, scaled or turned; picked anywhere else, it sits under where
// the hand let go (over it when there is no room below). It stays inside the window.
import { computed, signal, untracked, View, type ViewRef } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { Button, IconButton } from '../ui/button';
import { TOUCH } from '../ui/touch';
import { unzoom } from '../ui/zoom';
import { launching, selection } from '../store';
import { isFocused, pickedHidden, pickedLayers, subject, toggleFocus, toggleHide, workArea, writing } from './feedback';
import { commentOnPick } from './start-words';
import { quoteSelection } from './said-moment';
import { keyPicked } from './key-picked';
import { comparing } from './compare';
import { settingsOpen } from './settings-open';
import { KeyActions } from './key-actions';
import { looping } from './preview-stage';
import { centrePicked, pickedBoxes, transforming } from './transform-box';
import { pickLabels } from './pick-labels';
import { keyLabel } from '../shortcuts';
import { pickedNode } from './node-pick';
import { isOpen } from '../panels';
import { lookingAt, toggleLook } from './held-mapping';
import { textEdit } from './text-edit';
import type { Rect } from './toolbar-place';

/** Where the hand last let go, in the window's points (not a signal: a press on the toolbar itself must not move it). */
let lastUp: { x: number; y: number } | null = null;
export const handNow = () => lastUp;
/** What was picked when the hand went down, and a count of the let-gos that end a drag that picked as it went (the
 * range bar): the toolbar goes to where that hand let go, not where the one before did. */
let pickAtDown: unknown[] = [];
const dragLetGo = signal(0);
const pickNow = () => [untracked(selection), untracked(keyPicked)];
/** The window's root hears every press go down, before the view under it does. */
export const notePress = () => {
  pickAtDown = pickNow();
};
/** The window's root hears every press let go, before the view under it does (so before the pick it makes). */
export const noteHand = (p: { x: number; y: number }) => {
  if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) return;
  lastUp = p;
  if (pickNow().some((v, i) => v !== pickAtDown[i])) dragLetGo.set(untracked(dragLetGo) + 1);
};

/** Where the frame is, as last laid out or under the pointer: its top-left and its width in the window's points. Its
 * points per frame pixel are worked out from the width when asked: another film can have more pixels in a frame laid
 * out as this one is, and no new layout says so. */
let frameAt: { x: number; y: number; w: number } | null = null;
/** The frame laid out (preview.tsx measures it): `page` its top-left in the window (as the view's measure has it, before
 * the UI's zoom), `k` its points per frame pixel. */
export const noteFrameAt = (page: { x: number; y: number }, k: number) => {
  const p = unzoom(page);
  if (Number.isFinite(p.x) && Number.isFinite(p.y) && k > 0) frameAt = { ...p, w: k * frameSize().w };
};
/** The frame view's ref and layout handler: it is measured each time it is laid out, so what opens by the frame knows
 * where it is before the pointer has been over it. `ref` is the view's other ref, if any (the guide's spot). */
export function frameLayout(ref: ((r: ViewRef) => void) | undefined, k: () => number) {
  let view: ViewRef | undefined;
  return {
    ref: (r: ViewRef) => ((view = r), ref?.(r)),
    onLayout: () =>
      void view?.measure().then(
        (m) => m && noteFrameAt(m.pagePosition, k()),
        () => null,
      ),
  };
}
/** The pointer on the frame, pressed or passing over it: `page` where it is in the window (as the event has it, before
 * the UI's zoom), `at` where on the frame, `k` the frame's points per frame pixel. A zoomed-in picture moves under the
 * pointer without a new layout, so the pointer keeps it current. */
export const noteFrame = (page: { x: number; y: number }, at: { x: number; y: number }, k: number) => noteFrameAt({ x: page.x - at.x, y: page.y - at.y }, k);

/** The frame's size in frame pixels, as the preview draws it (1920 × 1080 until the composition's timeline is read). */
const frameSize = () => ({ w: previewFormat()?.width ?? 1920, h: previewFormat()?.height ?? 1080 });

/** The frame in the window's points (null: not laid out yet). */
export function frameRect(): Rect | null {
  const f = frameAt;
  const size = frameSize();
  return f ? { ...f, h: (size.h * f.w) / size.w } : null;
}

/** A rectangle in frame pixels, in the window's points: only its part on the frame (null: none of it is). */
function onFrame(r: Rect | null | undefined): Rect | null {
  const f = frameAt;
  if (!f || !r) return null;
  const size = frameSize();
  const k = f.w / size.w;
  const x0 = Math.max(0, r.x);
  const y0 = Math.max(0, r.y);
  const x1 = Math.min(size.w, r.x + r.w);
  const y1 = Math.min(size.h, r.y + r.h);
  if (x1 < x0 || y1 < y0) return null;
  return { x: f.x + x0 * k, y: f.y + y0 * k, w: (x1 - x0) * k, h: (y1 - y0) * k };
}

/** What the words are about on the frame, in the window's points: the circled region, else what is picked where it was
 * picked (it stays while the film moves on, so the words do not follow it about); null when it was not picked there. */
export const saidOnFrame = (): Rect | null => onFrame(selection()?.region ?? selection()?.box);

/** What was picked on the frame, in the window's points: the picked elements' boxes as the stage draws them (their
 * bounds, however they are turned), else the circled region or the pick's box; only the part on the frame, as an element
 * can reach past its edges (the toolbar goes under what is seen); null when the hand let go off the frame. */
function pickedOnFrame(): Rect | null {
  const at = frameRect();
  const h = lastUp;
  if (!at || !h) return null;
  if (h.x < at.x || h.y < at.y || h.x > at.x + at.w || h.y > at.y + at.h) return null;
  const pts = pickedBoxes().flatMap((b) => b.quad);
  const s = selection();
  const r = s?.region ?? s?.box;
  const frame: Rect | null = pts.length
    ? (() => {
        const xs = pts.map((p) => p[0]);
        const ys = pts.map((p) => p[1]);
        return { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
      })()
    : r
      ? { x: r.x, y: r.y, w: r.w, h: r.h }
      : null;
  return onFrame(frame);
}

/** Room between what it sits by and the toolbar, and between it and the window's edge. */
const GAP = 16;
const EDGE = 8;
const SIZE = TOUCH ? 'lg' : 'sm';

export function PickToolbar() {
  const area = signal({ w: 0, h: 0 });
  // where the hand let go when what is picked last changed: worked out again only when the pick changes
  const hand = computed(() => (selection(), keyPicked(), dragLetGo(), lastUp));
  // what was picked on the frame follows the picked box as the stage draws it (moved, or the playhead moved)
  const byBox = computed(() => (hand(), pickedOnFrame()));
  const size = signal({ w: 0, h: 0 });
  const keys = () => keyPicked().size > 0;
  // a stretch of time picked alone, by I/O, the range bar or Alt and a box on the lanes
  const stretchAlone = () => selection()?.scope === 'range' && !!workArea();
  const shown = () =>
    (!!selection() || keys()) &&
    !transforming() &&
    // a text edited where it is drawn: its field sits under the box, where the toolbar would (text-edit.tsx)
    !textEdit() &&
    !writing() &&
    !subject() &&
    !launching() &&
    !settingsOpen() &&
    !comparing() &&
    // a node is picked where the graph shows it: with the graph hidden there is nothing for its toolbar to sit by
    !(pickedNode() && !isOpen('graph'));
  const place = () => {
    const a = area();
    const s = size();
    // under (else over) the picked box, or the point the hand let go
    const box = byBox();
    const h = hand() ?? { x: a.w / 2, y: a.h / 2 };
    const by = box ?? { x: h.x, y: h.y, w: 0, h: 0 };
    const x = Math.max(EDGE, Math.min(by.x + by.w / 2 - s.w / 2, a.w - s.w - EDGE));
    // Leave the name tab below the box and the rotation handle above it clear.
    const below = by.y + by.h + (box && pickLabels() ? 34 : GAP);
    const above = by.y - (box ? 36 : GAP) - s.h;
    // A captured drag can end outside the window, even when it started on a visible row.
    const y = Math.max(EDGE, Math.min(below + s.h + EDGE <= a.h ? below : above, a.h - s.h - EDGE));
    return { x, y };
  };
  return (
    <If when={shown()}>
      <View class="absolute inset-0" style={{ pointerEvents: 'box-none' }} onLayout={(e) => area.set({ w: e.bounds.size.width, h: e.bounds.size.height })}>
        <View
          class="absolute flex-row items-center gap-(--space-1) rounded-(--radius-full) bg-primary-container p-(--space-1) shadow-lg"
          style={{ left: place().x, top: place().y }}
          onLayout={(e) => size.set({ w: e.bounds.size.width, h: e.bounds.size.height })}
          testID="pick-toolbar"
        >
          {/* keyframes: their own actions (timeline-keys.tsx) */}
          <If
            when={keys()}
            else={
              <>
                {/* a node of a layer's graph: its layer's own actions are the layer's */}
                <If when={!pickedNode()}>
                  <If when={pickedLayers().length}>
                    <IconButton
                      icon={pickedHidden() ? 'eye' : 'eye-off'}
                      label={`${pickedHidden() ? tr('timeline.show', { name: pickedLayers().join(tr('common.list_sep')) }) : tr('timeline.hide', { name: pickedLayers().join(tr('common.list_sep')) })} (H)`}
                      size={SIZE}
                      selected={pickedHidden()}
                      onPress={toggleHide}
                      testID="pick-hide"
                    />
                  </If>
                  <If when={selection()?.layer || pickedLayers().length}>
                    <IconButton
                      icon="scan-eye"
                      label={`${isFocused() ? tr('preview.see_all') : tr('preview.solo')} (F)`}
                      size={SIZE}
                      selected={isFocused()}
                      onPress={toggleFocus}
                      testID="pick-focus"
                    />
                  </If>
                  {/* a stretch alone: play it over and over (the work area, docs/decisions/timeline.md §7.5) */}
                  <If when={stretchAlone()}>
                    <IconButton
                      icon="repeat"
                      label={looping() ? tr('preview.loop_off') : tr('preview.loop_on')}
                      size={SIZE}
                      selected={looping()}
                      onPress={() => looping.set(!looping())}
                      testID="pick-loop"
                    />
                  </If>
                  {/* an element on the frame: back to the frame's middle (⌘ / Ctrl + Home) */}
                  <If when={selection()?.layer && pickedBoxes().length}>
                    <IconButton
                      icon="crosshair"
                      label={keyLabel('centre') ? `${tr('shortcut.centre')} (${keyLabel('centre')})` : tr('shortcut.centre')}
                      size={SIZE}
                      onPress={() => centrePicked('both')}
                      testID="pick-centre"
                    />
                  </If>
                </If>
                {/* a node: the preview shows the layer only up to it (只看这一步) */}
                <If when={pickedNode()}>
                  <IconButton
                    icon="scan-eye"
                    label={lookingAt()?.node === pickedNode() ? tr('preview.see_all') : tr('pick.look_step')}
                    size={SIZE}
                    selected={lookingAt()?.node === pickedNode()}
                    onPress={toggleLook}
                    testID="pick-look"
                  />
                </If>
              </>
            }
          >
            <KeyActions size={SIZE} />
          </If>
          <Button label={tr('pick.comment')} icon="feedback-pin" size={SIZE} variant="tonal" shortcut="C" onPress={commentOnPick} testID="pick-comment" />
          <IconButton icon="quote" label={`${tr('pick.quote')} (⇧C)`} size={SIZE} onPress={() => quoteSelection(selection())} testID="pick-quote" />
          <IconButton
            icon="x"
            label={`${tr('shortcut.clear')} (Esc)`}
            size={SIZE}
            onPress={() => (keys() ? keyPicked.set(new Set()) : selection.set(null))}
            testID="pick-close"
          />
        </View>
      </View>
    </If>
  );
}
