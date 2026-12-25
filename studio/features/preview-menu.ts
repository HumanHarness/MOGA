// The preview's right-click menu: what the selection toolbar and the keys do, on the element under the pointer. A right
// click on an element not yet picked picks it first (as a click would, alone), so the menu is about what it shows; a
// right click on nothing is about the whole frame, as 批注 is. 删除 comes last, in the error colour, and takes what is
// picked out of the composition (one change, undone by the snack bar's 撤回 or the undo key; delete-elements.ts); a
// nested composition picked as a whole (its row in the element list) has it too. 打开 is there only for a nested
// composition (only a composition opens), and 预合成 moves the elements picked into a new composition (precompose.ts).
import { untracked } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { activeTab, composition, info, playhead, selection, shownComposition, timeline } from '../store';
import { frameCoverEntry } from './project-cover';
import { keysFor } from '../shortcuts';
import type { MenuEntries } from '../ui/menu';
import { openLayer, opensLayer, sourceEntry } from './open-layer';
import { copy } from './copy';
import { deletable, deletePicked } from './delete-elements';
import { openLayerExport } from './export';
import { hasCamera, lookAtPicked } from './camera-tool';
import { isFocused, pickedHidden, pickedTracks, pickLayer, picksOf, commentOnPreviewed, quotePreviewed, sayAboutIt, toggleFocus, toggleHide } from './feedback';
import { quoteSelection } from './said-moment';
import { hovered, underPointer } from './element-hover';
import { elementIcon } from './labels';
import { precomposable, precomposePicked } from './precompose';
import { tsxShown } from './stage-page';

/** As the menu opens: the element under the pointer joins nothing, it is picked alone, unless it is picked already. */
export function pickUnderPointer() {
  const h = untracked(hovered);
  if (!h) return;
  if (picksOf(untracked(selection)).some((p) => p.layer === h.layer)) return;
  const part = untracked(timeline)
    ?.tracks.flatMap((t) => t.parts)
    .find((p) => p.layer === h.layer);
  const group = untracked(timeline)?.compositions?.find((g) => g.id === h.layer);
  if (part || group) pickLayer(part?.scene ?? group?.parent ?? '', h.layer, h.box);
}

/** 选择图层: everything stacked under the pointer, top first (core/pick-under.ts `stacked`), each picked alone by its
 * row, as Figma's Select layer menu does; the one picked now is checked. Only when more than one thing is there. */
function selectLayerEntry(picks: { layer: string }[]): MenuEntries[number] {
  const stack = underPointer();
  if (!stack || stack.layers.length < 2) return false;
  const names = new Map((timeline()?.tracks ?? []).flatMap((t) => t.parts.map((p) => [p.layer, p.name ?? p.layer] as const)));
  return {
    label: tr('menu.preview.select_layer'),
    icon: 'layers',
    testID: 'menu-select-layer',
    submenu: stack.layers.map(({ layer, box }) => ({
      label: names.get(layer) ?? layer,
      icon: elementIcon(layer),
      checked: picks.some((p) => p.layer === layer),
      onSelect: () => pickLayer(stack.scene, layer, box),
      testID: `menu-select-layer-${layer}`,
    })),
  };
}

/** What the menu offers for what is picked now (or the frame, with nothing picked). */
export function previewMenu(): MenuEntries {
  // a TSX tab sets no JSON composition: its frame picks, hides and comments the same way, while deleting, precomposing
  // and exporting go through the JSON composition and are left out there
  const json = !!composition();
  if (!json && !tsxShown()) return [];
  // the project's cover is a frame of a whole composition, in either format, not of an element shown alone
  const whole = activeTab()?.only ? '' : shownComposition();
  const s = selection();
  const picks = picksOf(s);
  const under = selectLayerEntry(picks);
  const remove = json &&
    deletable(s).length > 0 && {
      label: tr('menu.delete'),
      icon: 'trash' as const,
      shortcut: keysFor('delete'),
      destructive: true,
      onSelect: () => void deletePicked(),
      testID: 'menu-delete',
    };
  // a nested composition picked as a whole: open it, or take it out
  if (!picks.length && s?.scope === 'scene' && s.scene) {
    const scene = s.scene;
    return [
      { label: tr('menu.preview.open'), icon: 'app-window', onSelect: () => openLayer('', scene), testID: 'menu-open' },
      { label: tr('menu.copy_id'), icon: 'hash', onSelect: () => void copy(scene, scene), testID: 'menu-copy-id' },
      { type: 'separator' },
      remove,
    ];
  }
  if (!picks.length)
    return [
      under,
      under && { type: 'separator' as const },
      {
        label: tr('menu.preview.comment_frame'),
        icon: 'feedback-pin',
        shortcut: keysFor('comment'),
        onSelect: commentOnPreviewed,
        testID: 'menu-comment',
      },
      {
        label: tr('menu.preview.quote_frame'),
        icon: 'quote',
        shortcut: keysFor('cite'),
        onSelect: quotePreviewed,
        testID: 'menu-quote',
      },
      !!whole && { type: 'separator' as const },
      // the project's cover: this frame of this composition
      !!whole && frameCoverEntry(whole, info()?.compositions.find((c) => c.name === whole)?.title ?? whole, untracked(playhead)),
    ];
  const one = picks.length === 1 ? picks[0]! : null;
  const tracks = pickedTracks().length > 0;
  return [
    under,
    under && { type: 'separator' as const },
    { label: tr('menu.preview.comment'), icon: 'feedback-pin', shortcut: keysFor('comment'), onSelect: sayAboutIt, testID: 'menu-comment' },
    { label: tr('menu.preview.quote'), icon: 'quote', shortcut: keysFor('cite'), onSelect: () => quoteSelection(selection()), testID: 'menu-quote' },
    { type: 'separator' },
    one &&
      opensLayer(one.scene, one.layer) && {
        label: tr('menu.preview.open'),
        icon: 'app-window',
        onSelect: () => openLayer(one.scene, one.layer),
        testID: 'menu-open',
      },
    one && sourceEntry(one.layer),
    json &&
      precomposable().length > 0 && {
        label: tr('menu.preview.precompose'),
        icon: 'combine',
        onSelect: () => void precomposePicked(),
        testID: 'menu-precompose',
      },
    // a composition with a camera: the camera filming here turns to them, as After Effects' Look at Selected Layers
    hasCamera() &&
      picks.length > 0 && {
        label: tr('preview.camera_look_at'),
        icon: 'scan-eye',
        onSelect: () => void lookAtPicked(picks.map((p) => p.layer)),
        testID: 'menu-camera-look-at',
      },
    {
      label: isFocused() ? tr('menu.preview.show_all') : tr('menu.preview.solo'),
      icon: isFocused() ? 'eye' : 'focus',
      shortcut: keysFor('focus'),
      onSelect: toggleFocus,
      testID: 'menu-solo',
    },
    tracks && {
      label: pickedHidden() ? tr('menu.preview.unhide') : tr('menu.preview.hide'),
      icon: pickedHidden() ? 'eye' : 'eye-off',
      shortcut: keysFor('hide'),
      onSelect: toggleHide,
      testID: 'menu-hide',
    },
    { type: 'separator' },
    json && one && { label: tr('menu.preview.export'), icon: 'download', onSelect: openLayerExport, testID: 'menu-export' },
    one && { label: tr('menu.copy_id'), icon: 'hash', onSelect: () => void copy(one.layer, one.layer), testID: 'menu-copy-id' },
    { type: 'separator' },
    { label: tr('menu.preview.clear'), icon: 'x', shortcut: keysFor('clear'), onSelect: () => selection.set(null), testID: 'menu-clear' },
    { type: 'separator' },
    remove,
  ];
}
