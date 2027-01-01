// The preview's right-click menu: what the selection toolbar and the keys do, on the element under the pointer. A right
// click on an element not yet picked picks it first (as a click would, alone), so the menu is about what it shows; a
// right click on nothing is about the whole frame, as 批注 is. 删除 comes last, in the error colour, and takes what is
// picked out of the composition (one change, undone by the snack bar's 撤回 or the undo key; delete-elements.ts); a
// nested composition picked as a whole has it too. The element list's rows offer the same menu, with what only a
// row does (tsx-nodes.tsx). 打开 shows an element, or a nested composition as it is placed, alone, and 预合成 moves the
// elements picked into a new composition (precompose.ts).
import { clipOf } from './timeline-rows';
import { viewOnlyNow } from './project-access';
import { untracked } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { activeTab, info, playhead, selection, shownComposition } from '../store';
import { frameCoverEntry } from './project-cover';
import { keysFor } from '../shortcuts';
import type { MenuEntries } from '../ui/menu';
import { openLayer, opensLayer, sourceEntry } from './open-layer';
import { copy } from './copy';
import { deletable, deletePicked } from './delete-elements';
import { openLayerExport } from './export';
import { hasCamera, lookAtPicked } from './camera-tool';
import { isFocused, pickedHidden, pickedLayers, pickLayer, picksOf, quotePreviewed, toggleFocus, toggleHide } from './feedback';
import { commentOnFrame, commentOnPick } from './start-words';
import { quoteSelection } from './said-moment';
import { hovered, underPointer } from './element-hover';
import { elementIcon } from './labels';
import { partPicked } from './page-pick';
import { precomposable, precomposePicked } from './precompose';
import { tsxShown } from './stage-page';

/** As the menu opens: the element under the pointer joins nothing, it is picked alone, unless it is picked already. */
export function pickUnderPointer() {
  const h = untracked(hovered);
  if (!h) return;
  const s = untracked(selection);
  if (picksOf(s).some((p) => p.layer === h.layer) || (h.part && partPicked(s, h.part))) return;
  pickLayer(untracked(underPointer)?.scene ?? '', h.layer, h.box);
}

/** 选择图层: everything stacked under the pointer, top first (core/pick-under.ts `stacked`), each picked alone by its
 * row, as Figma's Select layer menu does; the one picked now is checked. Only when more than one thing is there. */
function selectLayerEntry(picks: { layer: string }[]): MenuEntries[number] {
  const stack = underPointer();
  if (!stack || stack.layers.length < 2) return false;
  return {
    label: tr('menu.preview.select_layer'),
    icon: 'layers',
    testID: 'menu-select-layer',
    submenu: stack.layers.map(({ layer, box }) => ({
      label: clipOf(layer)?.name ?? layer,
      icon: elementIcon(layer),
      checked: picks.some((p) => p.layer === layer),
      onSelect: () => pickLayer(stack.scene, layer, box),
      testID: `menu-select-layer-${layer}`,
    })),
  };
}

/** What the menu offers for what is picked now (or the frame, with nothing picked). `more` is what the place it opens
 * from adds: the element list's row has the element as a package and a clip's sound effects. */
export function previewMenu(more: MenuEntries = []): MenuEntries {
  if (!tsxShown()) return [];
  const edits = !viewOnlyNow();
  // the project's cover is a frame of a whole composition, not of an element shown alone
  const whole = activeTab()?.only ? '' : shownComposition();
  const s = selection();
  const picks = picksOf(s);
  const under = selectLayerEntry(picks);
  const remove = edits &&
    deletable(s).length > 0 && {
      label: tr('menu.delete'),
      icon: 'trash' as const,
      shortcut: keysFor('delete'),
      destructive: true,
      onSelect: () => void deletePicked(),
      testID: 'menu-delete',
    };
  if (!picks.length)
    return [
      under,
      under && { type: 'separator' as const },
      {
        label: tr('menu.preview.comment_frame'),
        icon: 'feedback-pin',
        shortcut: keysFor('comment'),
        onSelect: commentOnFrame,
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
  const tracks = pickedLayers().length > 0;
  return [
    under,
    under && { type: 'separator' as const },
    { label: tr('menu.preview.comment'), icon: 'feedback-pin', shortcut: keysFor('comment'), onSelect: commentOnPick, testID: 'menu-comment' },
    { label: tr('menu.preview.quote'), icon: 'quote', shortcut: keysFor('cite'), onSelect: () => quoteSelection(selection()), testID: 'menu-quote' },
    { type: 'separator' },
    one &&
      opensLayer(one.layer) && {
        label: tr('menu.preview.open'),
        icon: 'app-window',
        onSelect: () => openLayer(one.layer),
        testID: 'menu-open',
      },
    one && sourceEntry(one.layer),
    edits &&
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
    one && { label: tr('menu.preview.export'), icon: 'download', onSelect: openLayerExport, testID: 'menu-export' },
    one && { label: tr('menu.copy_id'), icon: 'hash', onSelect: () => void copy(one.layer, one.layer), testID: 'menu-copy-id' },
    { type: 'separator' },
    ...more,
    { type: 'separator' },
    { label: tr('menu.preview.clear'), icon: 'x', shortcut: keysFor('clear'), onSelect: () => selection.set(null), testID: 'menu-clear' },
    { type: 'separator' },
    remove,
  ];
}
