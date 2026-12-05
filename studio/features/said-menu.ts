// The right-click menu of something said about the composition (a comment, a good or bad mark): on its tick on the
// play bar and on its row in 反馈与历史. What its row's buttons do, and going to it.
import { t as tr } from 'nsh/i18n';
import { quote, settleNote, tell, timeline } from '../store';
import type { MenuEntries } from '../ui/menu';
import { copy } from './copy';
import { noteFocused, seek } from './feedback';
import type { Item } from './said';

/** Opens what a tick marks: the playhead goes to it and its card opens over the frame (a mark is a note too). */
export function openSaid(it: Item) {
  seek(it.t);
  noteFocused.set(it.note?.id ?? it.example?.id ?? null);
}

export function saidMenu(it: Item): MenuEntries {
  const e = it.example;
  const id = it.note?.id ?? e?.id;
  // what the person can settle: a mark whose element is still there, or any comment
  const mine = !e?.gone && !!id;
  const comp = timeline()?.composition;
  return [
    { label: tr('menu.said.open'), icon: 'message-square', onSelect: () => openSaid(it), testID: `said-open-${it.key}` },
    { label: tr('menu.said.go'), icon: 'clock', onSelect: () => seek(it.t), testID: `said-go-${it.key}` },
    { type: 'separator' },
    (e || (it.note && comp)) && {
      label: tr('menu.preview.quote'),
      icon: 'quote',
      onSelect: () => {
        quote(e ? { kind: 'example', id: e.id } : { kind: 'note', composition: comp!, id: it.note!.id });
        tell(tr('comments.quoted'));
      },
      testID: `said-quote-${it.key}`,
    },
    it.text && { label: tr('menu.said.copy'), icon: 'copy', onSelect: () => void copy(it.text, it.text.slice(0, 24)), testID: `said-copy-${it.key}` },
    { type: 'separator' },
    mine &&
      (it.open
        ? { label: tr('comments.resolve'), icon: 'check', onSelect: () => void settleNote(id!, 'resolved'), testID: `said-resolve-${it.key}` }
        : { label: tr('comments.reopen'), icon: 'rotate-ccw-clock', onSelect: () => void settleNote(id!, 'open'), testID: `said-reopen-${it.key}` }),
  ];
}
