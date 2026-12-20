// The words being typed in the composer, kept per conversation across panels and restarts (studio/features/chat.tsx).
import { signal, Storage } from 'nsh';
import type { RichNodeJSON } from 'nsh/base';
import { projectId } from '../api';
import { chat } from '../store';

/** The words being typed, by conversation (as Tobs keeps a draft per channel): the composer that goes (a panel switched
 * to and from) or the app that closes comes back to them, chips and all. A new conversation's are its project's. */
const typed = signal<Record<string, RichNodeJSON>>({});
const TYPED = 'moga.typed';
void Storage.getItem(TYPED).then((v) => {
  try {
    if (v) typed.set({ ...JSON.parse(v), ...typed() });
  } catch {}
});
export const typedKey = () => chat()?.id ?? `new:${projectId()}`;
export const typedOf = (key: string) => typed()[key];
let keeping: ReturnType<typeof setTimeout> | undefined;
/** Keeps a conversation's words (none: forgets them), written to the disk a moment after the typing stops. */
export function keepTyped(key: string, doc: RichNodeJSON | null) {
  const { [key]: _, ...rest } = typed();
  typed.set(doc ? { ...rest, [key]: doc } : rest);
  clearTimeout(keeping);
  keeping = setTimeout(() => void Storage.setItem(TYPED, JSON.stringify(typed())), 300);
}
