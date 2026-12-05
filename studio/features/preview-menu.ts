// The preview's right-click menu: what the selection toolbar and the keys do, on the element under the pointer. A right
// click on an element not yet picked picks it first (as a click would, alone), so the menu is about what it shows; a
// right click on nothing is about the whole frame, as 批注 is.
import { untracked } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { composition, selection, timeline } from '../store';
import { keysFor } from '../shortcuts';
import type { MenuEntries } from '../ui/menu';
import { copy } from './copy';
import { openLayerExport } from './export';
import {
  isFocused,
  openLayer,
  pickedHidden,
  pickedTracks,
  pickFrame,
  pickLayer,
  picksOf,
  pickWholeFrame,
  quoteSelection,
  sayAboutIt,
  toggleFocus,
  toggleHide,
} from './feedback';
import { hovered } from './preview-stage';

/** As the menu opens: the element under the pointer joins nothing, it is picked alone, unless it is picked already. */
export function pickUnderPointer() {
  const h = untracked(hovered);
  if (!h) return;
  if (picksOf(untracked(selection)).some((p) => p.layer === h.layer)) return;
  const part = untracked(timeline)
    ?.tracks.flatMap((t) => t.parts)
    .find((p) => p.layer === h.layer);
  if (part) pickLayer(part.scene, h.layer, h.box);
}

/** What the menu offers for what is picked now (or the frame, with nothing picked). */
export function previewMenu(): MenuEntries {
  if (!composition()) return [];
  const s = selection();
  const picks = picksOf(s);
  if (!picks.length)
    return [
      {
        label: tr('menu.preview.comment_frame'),
        icon: 'message-square-plus',
        shortcut: keysFor('comment'),
        onSelect: () => void pickWholeFrame().then(sayAboutIt),
        testID: 'menu-comment',
      },
      {
        label: tr('menu.preview.quote_frame'),
        icon: 'quote',
        shortcut: keysFor('cite'),
        onSelect: () => {
          pickFrame();
          quoteSelection(selection());
        },
        testID: 'menu-quote',
      },
    ];
  const one = picks.length === 1 ? picks[0]! : null;
  const tracks = pickedTracks().length > 0;
  return [
    { label: tr('menu.preview.comment'), icon: 'message-square-plus', shortcut: keysFor('comment'), onSelect: sayAboutIt, testID: 'menu-comment' },
    { label: tr('menu.preview.quote'), icon: 'quote', shortcut: keysFor('cite'), onSelect: () => quoteSelection(selection()), testID: 'menu-quote' },
    { type: 'separator' },
    one && { label: tr('menu.preview.open'), icon: 'app-window', onSelect: () => openLayer(one.scene, one.layer), testID: 'menu-open' },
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
    { label: tr('menu.preview.clear'), icon: 'x', shortcut: keysFor('clear'), onSelect: () => selection.set(null), testID: 'menu-clear' },
  ];
}
