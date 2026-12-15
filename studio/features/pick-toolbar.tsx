// A pick shows a small toolbar next to where the hand let go (docs/decisions/feedback.md#pick-toolbar): the actions of
// that pick (hide, focus, crop, 调整) and then 批注 (C) and 引用 (⇧C). Nothing else opens on a pick: 批注 opens the
// words (selection-toolbar.tsx) on what is picked, 引用 puts it in the chat's composer. It stays inside the window,
// under the hand, or over it when there is no room below.
import { computed, signal, View } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { Button, IconButton } from '../ui/button';
import { TOUCH } from '../ui/touch';
import { launching, selection } from '../store';
import { isFocused, pickedHidden, pickedTracks, quoteSelection, sayAboutIt, subject, toggleFocus, toggleHide, writing } from './feedback';
import { CropToggle } from './crop-trim';
import { keyPicked } from './key-picked';
import { inlinePick } from './adjusted';
import { AdjustToggle } from './adjust';
import { comparing } from './compare';
import { settingsOpen } from './settings-open';

/** Where the hand last let go, in the window's points (not a signal: a press on the toolbar itself must not move it). The
 * words open by it too (selection-toolbar.tsx). */
let lastUp: { x: number; y: number } | null = null;
export const handNow = () => lastUp;
/** The window's root hears every press let go, before the view under it does (so before the pick it makes). */
export const noteHand = (p: { x: number; y: number }) => {
  if (Number.isFinite(p.x) && Number.isFinite(p.y)) lastUp = p;
};

/** Room between the hand and the toolbar, and between it and the window's edge. */
const GAP = 16;
const EDGE = 8;
const SIZE = TOUCH ? 'lg' : 'sm';

export function PickToolbar() {
  const area = signal({ w: 0, h: 0 });
  // where the hand let go when what is picked last changed: worked out again only when the pick changes
  const hand = computed(() => (selection(), keyPicked(), lastUp));
  const size = signal({ w: 0, h: 0 });
  const shown = () =>
    ((!!selection() && selection() !== inlinePick()) || keyPicked().size > 0) && !writing() && !subject() && !launching() && !settingsOpen() && !comparing();
  const place = () => {
    const a = area();
    const s = size();
    const h = hand() ?? { x: a.w / 2, y: a.h / 2 };
    const x = Math.max(EDGE, Math.min(h.x - s.w / 2, a.w - s.w - EDGE));
    const below = h.y + GAP;
    const y = below + s.h + EDGE <= a.h ? below : Math.max(EDGE, h.y - GAP - s.h);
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
          <If when={pickedTracks().length}>
            <IconButton
              icon={pickedHidden() ? 'eye' : 'eye-off'}
              label={`${pickedHidden() ? tr('timeline.show', { name: pickedTracks().join(tr('common.list_sep')) }) : tr('timeline.hide', { name: pickedTracks().join(tr('common.list_sep')) })} (H)`}
              size={SIZE}
              selected={pickedHidden()}
              onPress={toggleHide}
              testID="pick-hide"
            />
          </If>
          <If when={selection()?.layer || pickedTracks().length}>
            <IconButton
              icon="scan-eye"
              label={`${isFocused() ? tr('preview.see_all') : tr('preview.solo')} (F)`}
              size={SIZE}
              selected={isFocused()}
              onPress={toggleFocus}
              testID="pick-focus"
            />
          </If>
          <CropToggle />
          <AdjustToggle size={SIZE} />
          <Button
            label={tr('pick.comment')}
            icon="message-square-plus"
            size={SIZE}
            variant="tonal"
            shortcut="C"
            onPress={() => sayAboutIt()}
            testID="pick-comment"
          />
          <IconButton icon="quote" label={`${tr('pick.quote')} (⇧C)`} size={SIZE} onPress={() => quoteSelection(selection())} testID="pick-quote" />
          <IconButton icon="x" label={`${tr('shortcut.clear')} (Esc)`} size={SIZE} onPress={() => selection.set(null)} testID="pick-close" />
        </View>
      </View>
    </If>
  );
}
