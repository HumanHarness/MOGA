// @ in the feedback card's words: typing @ opens the palette to pick (palette.tsx pick), with the elements on screen at
// the playhead first and every card's picture, so a person sees what they name, and checks several at once; what is
// picked goes in as @name @name, and the note keeps what each named (`mentions`, kind:id), so an agent reading it over
// MCP knows which other element or stretch the person pointed at ("like @s2-stage's entrance").
import { signal, untracked, type InputRef, type Signal } from 'nsh';
import type { Ref } from '../api';
import { composition } from '../store';
import { pick, picking, refOfEntry } from './palette';
import type { Entry } from './palette-results';

/** A thing named as the note keeps it: kind:id (an element as element:<composition>/<id>); none for what a note cannot
 * point at. */
export function mentionOf(r: Ref): string | null {
  if (r.kind === 'layer' || r.kind === 'scene') return `element:${r.composition ?? composition()}/${r.id}`;
  if (['composition', 'note', 'example', 'reference', 'media', 'asset'].includes(r.kind)) return `${r.kind}:${r.id}`;
  return null;
}

/** What was picked while writing: its @name in the words, and what it names. */
const picked = signal<{ name: string; mention: string }[]>([]);
export const clearMentions = () => picked.set([]);
/** What the words still @-mention, of what was picked (a name deleted from the words is dropped). */
export const mentioned = (text: string) => [
  ...new Set(
    picked()
      .filter((p) => text.includes(`@${p.name}`))
      .map((p) => p.mention),
  ),
];

/** The @ being typed just before the caret, and what follows it. */
export function atQuery(text: string, caret: number): { from: number; query: string } | null {
  const m = /(^|\s)@([^\s@]*)$/.exec(text.slice(0, caret));
  return m ? { from: caret - m[2]!.length - 1, query: m[2]! } : null;
}
/** What a note can name of what the palette finds. */
const nameable = (e: Entry) => {
  const r = refOfEntry(e);
  return !!r && !!mentionOf(r);
};

/** The typed @query replaced by @name for each thing picked, then a space; the note keeps what each names. */
export function insertMentions(text: string, caret: number, at: { from: number }, es: Entry[]): { text: string; caret: number } {
  const names = es.map((e) => {
    const name = e.title.replace(/\s+/g, '').slice(0, 24);
    const ref = refOfEntry(e);
    const mention = ref && mentionOf(ref);
    if (mention) picked.update((all) => [...all.filter((p) => p.name !== name), { name, mention }]);
    return name;
  });
  const put = names.map((n) => `@${n} `).join('');
  return { text: text.slice(0, at.from) + put + text.slice(caret), caret: at.from + put.length };
}

/**
 * @ for a field whose words are `text`: where its caret is (`caret`, fed by the field), the send key (`enter`) and a
 * change of the words (`change`), which opens the palette to pick when an @ has just been typed at a word's start
 * (palette.tsx pick: what is on screen first, several at once). What comes back goes in where the @ was, and the caret
 * back into the field; Escape there leaves the @ as typed. `ref` takes the field.
 */
export function mentionField(text: Signal<string>, send: () => void) {
  let field: InputRef | undefined;
  const caret = signal(0);
  /** The @ left as typed when its pick was closed with nothing, so it does not open again while it is edited. */
  let dismissed: number | null = null;
  const back = (at: number) => setTimeout(() => (field?.focus(), field?.setSelection(at)), 60);
  const open = (v: string, c: number) => {
    const at = atQuery(v, c);
    if (!at || at.from === dismissed || untracked(picking)) return;
    pick(
      {
        can: nameable,
        done: (es) => {
          // the words as they are now: the @query still ends at the caret the field had
          const now = atQuery(untracked(text), untracked(caret)) ?? at;
          const next = insertMentions(untracked(text), untracked(caret), now, es);
          text.set(next.text);
          caret.set(next.caret);
          back(next.caret);
        },
        cancel: () => {
          dismissed = at.from;
          back(untracked(caret));
        },
      },
      at.query,
    );
  };
  return {
    caret,
    ref: (r: InputRef) => (field = r),
    enter: send,
    change: (v: string) => {
      const was = untracked(text);
      // where the caret lands after this change: typing moves it by what was added
      const c = Math.max(0, Math.min(v.length, untracked(caret) + v.length - was.length));
      text.set(v);
      caret.set(c);
      // only what was just typed opens it: an @ typed, or pasted with its query
      if (v.length > was.length) open(v, c);
    },
  };
}
export type MentionField = ReturnType<typeof mentionField>;
