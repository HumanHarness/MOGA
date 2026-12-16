// The right-click menu of something said about the composition (a comment, a good or bad mark): on its tick on the
// play bar and on its row in 反馈与历史. What its row's buttons do, and going to it.
import { t as tr } from 'nsh/i18n';
import { noteComposition, quote, refresh, tell } from '../store';
import { seenRebuilt, settleNote } from '../notes';
import { rpc } from '../api';
import { here } from '../scope';
import type { MenuEntries } from '../ui/menu';
import { copy } from './copy';
import { noteFocused, seek } from './feedback';
import type { Item } from './said';
import { rebuiltShown } from './said-targets';

/** The person has read a note (opening it), or keeps it for later (unread). */
async function readNote(id: string, unread = false) {
  const w = here();
  await rpc('mark_read', { ids: [id], ...(unread ? { unread: true } : {}) }, w);
  await w.run(refresh);
}

/** Looks at a piece without opening it (its row in 反馈 unfolded): the playhead goes to it, and it is read. */
export function peekSaid(it: Item) {
  seek(it.t);
  if (it.note?.unread) void readNote(it.note.id);
}

/** Opens what a tick marks: the playhead goes to it and its card opens over the frame (a mark is a note too). */
export function openSaid(it: Item) {
  // opening it is reading it
  peekSaid(it);
  noteFocused.set(it.note?.id ?? it.example?.id ?? null);
  // opening it is seeing that what it is about was made again: the mark goes, shown on this card until it closes
  const rebuilt = new Set((it.targets ?? []).flatMap((x, i) => (x.rebuilt ? [i] : [])));
  rebuiltShown.set(it.note && rebuilt.size ? { id: it.note.id, at: rebuilt } : null);
  if (it.note && rebuilt.size) void seenRebuilt(it.note.id);
}

export function saidMenu(it: Item): MenuEntries {
  const e = it.example;
  const id = it.note?.id ?? e?.id;
  // what the person can settle: a mark whose element is still there, or any comment
  const mine = !e?.gone && !!id;
  const comp = noteComposition();
  return [
    { label: tr('menu.said.open'), icon: 'message-square', onSelect: () => openSaid(it), testID: `said-open-${it.key}` },
    { label: tr('menu.said.go'), icon: 'clock', onSelect: () => seek(it.t), testID: `said-go-${it.key}` },
    it.note && {
      label: it.note.unread ? tr('menu.said.read') : tr('menu.said.unread'),
      icon: it.note.unread ? 'mail-check' : 'circle-dot',
      onSelect: () => void readNote(it.note!.id, !it.note!.unread),
      testID: `said-read-${it.key}`,
    },
    { type: 'separator' },
    (e || (it.note && (comp || it.note.on))) && {
      label: tr('menu.preview.quote'),
      icon: 'quote',
      onSelect: () => {
        quote(
          e
            ? { kind: 'example', id: e.id }
            : it.note!.on
              ? { kind: 'note', composition: '', on: it.note!.on, id: it.note!.id }
              : { kind: 'note', composition: comp!, id: it.note!.id },
        );
        tell(tr('comments.quoted'));
      },
      testID: `said-quote-${it.key}`,
    },
    it.text && { label: tr('menu.said.copy'), icon: 'copy', onSelect: () => void copy(it.text, it.text.slice(0, 24)), testID: `said-copy-${it.key}` },
    { type: 'separator' },
    mine &&
      it.open && {
        label: tr('feedback.not_planned'),
        icon: 'minus',
        onSelect: () => void settleNote(id!, 'resolved', 'not_planned'),
        testID: `said-not-planned-${it.key}`,
      },
    mine &&
      (it.open
        ? { label: tr('comments.resolve'), icon: 'check', onSelect: () => void settleNote(id!, 'resolved'), testID: `said-resolve-${it.key}` }
        : { label: tr('comments.reopen'), icon: 'rotate-ccw-clock', onSelect: () => void settleNote(id!, 'open'), testID: `said-reopen-${it.key}` }),
  ];
}
