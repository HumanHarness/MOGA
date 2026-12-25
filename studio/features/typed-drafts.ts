// The words being typed in the composer, kept per conversation across panels and restarts (studio/features/chat.tsx).
import { signal, Storage } from 'nsh';
import type { RichNodeJSON } from 'nsh/base';
import { projectId } from '../api';
import { chat, opening } from '../store';
import { chipsIn } from './draft';

/** The words being typed, by conversation (as Tobs keeps a draft per channel): the composer that goes (a panel switched
 * to and from) or the app that closes comes back to them, chips and all. A new conversation's are its project's. */
const typed = signal<Record<string, RichNodeJSON>>({});
const TYPED = 'moga.typed';
void Storage.getItem(TYPED).then((v) => {
  try {
    if (v) typed.set({ ...JSON.parse(v), ...typed() });
  } catch {}
});
/** Whose words the composer holds: those of the conversation asked for last, there or still on its way; a new one's,
 * and those typed before the project's last conversation is known, are the project's until it is there. */
export const typedKey = () => {
  const o = opening();
  return (o ? o.id : chat()?.id) ?? `new:${projectId()}`;
};
/** The words of conversation `to`, as the composer, holding `now`, goes to it from `from`: what was typed before it was
 * there comes along, after a draft it already had. The editor says a turn late that its words changed, so the last of
 * them are kept here. */
export function typedBefore(from: string, to: string, now: RichNodeJSON): RichNodeJSON | undefined {
  if (from) keepTyped(from, now);
  const words = from === `new:${projectId()}` && !to.startsWith('new:') ? typedOf(from) : undefined;
  if (!words) return typedOf(to);
  keepTyped(from, null);
  const had = typedOf(to);
  return had ? { ...had, content: [...(had.content ?? []), ...(words.content ?? [])] } : words;
}
export const typedOf = (key: string) => typed()[key];
let keeping: ReturnType<typeof setTimeout> | undefined;
/** Keeps a conversation's words and chips (none: forgets them), written to the disk a moment after the typing stops. */
export function keepTyped(key: string, doc: RichNodeJSON | null) {
  const { [key]: _, ...rest } = typed();
  const has = doc && chipsIn(doc);
  typed.set(has && (has.words || has.chips.length) ? { ...rest, [key]: doc } : rest);
  clearTimeout(keeping);
  keeping = setTimeout(() => void Storage.setItem(TYPED, JSON.stringify(typed())), 300);
}
