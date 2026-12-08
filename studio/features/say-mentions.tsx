// @ in the feedback card's words: typing @ opens the palette to pick (palette.tsx pick), with the elements on screen at
// the playhead first and every card's picture, so a person sees what they name, and checks several at once; what is
// picked goes into the words as chips, each with its kind's icon and its name, as the chat's composer shows what a
// message takes along (draft.tsx), and Backspace deletes one as it deletes a character. The note keeps what each chip
// names (`mentions`, kind:id), so an agent reading it over MCP knows which other element or stretch the person pointed
// at ("like @s2-stage's entrance"); its words say @name where a chip was.
import { cleanup, signal, untracked, type Signal } from 'nsh';
import { command, type RichNodeJSON } from 'nsh/base';
import type { Ref } from '../api';
import { composition, sendKey } from '../store';
import { imeGuard, sends } from '../ui/send-keys';
import { sendKeyNow } from '../ui/keyboard';
import { pick, picking, refOfEntry } from './palette';
import { iconOfEntry, inkOfEntry, type Entry } from './palette-results';
import { chipsIn, noteEditor, textOf } from './draft';

/** A thing named as the note keeps it: kind:id (an element as element:<composition>/<id>); none for what a note cannot
 * point at. */
export function mentionOf(r: Ref): string | null {
  if (r.kind === 'layer' || r.kind === 'scene') return `element:${r.composition ?? composition()}/${r.id}`;
  if (['composition', 'note', 'example', 'reference', 'media', 'asset'].includes(r.kind)) return `${r.kind}:${r.id}`;
  return null;
}

/** What a note can name of what the palette finds. */
const nameable = (e: Entry) => {
  const r = refOfEntry(e);
  return !!r && !!mentionOf(r);
};

/** A picked thing as a chip: its name, its kind's icon and colour as the picker drew it; its key is what the note keeps
 * (kind:id). */
function chipFor(e: Entry): RichNodeJSON | null {
  const ref = refOfEntry(e);
  const mention = ref && mentionOf(ref);
  if (!ref || !mention) return null;
  // the icon and colour its card had in the picker
  return { type: 'chip', attrs: { key: mention, label: e.title, icon: iconOfEntry(e), tone: 'neutral', ink: inkOfEntry(e) } };
}

/**
 * The words of a note, `text` as plain words (each chip its @name), in a rich editor whose chips are what it
 * @-mentions. An @ typed at a word's start opens the palette to pick (what is on screen first, several at once); what
 * comes back goes in as chips where the @ was, and the caret back into the words; Escape there leaves the @ as typed.
 * The send key (the chat's setting) calls `send`; the other Enter keys start a line.
 */
export function mentionEditor(text: Signal<string>, send: () => void) {
  const ime = imeGuard();
  const ed = noteEditor((key) => {
    if (ed.composing || ime.active) return;
    if (sends(key, sendKeyNow(untracked(sendKey)))) send();
    else ed.run(command('splitBlock'));
  });
  cleanup(() => {
    ime.dispose();
    ed.dispose();
  });
  const composing = signal(false);
  /** The words as last read from the editor. */
  let shown = '';
  /** How long the words were at the last change: only a change that adds to them opens the pick. */
  let length = 0;
  const read = () => {
    shown = textOf(ed.getJSON());
    text.set(shown);
  };
  /** Puts words in, as plain text (the guide's typing), or empties it (sent, or another tab's). */
  const put = (t: string) => {
    shown = t;
    length = t.length;
    ed.setContent(t ? { type: 'doc', content: t.split('\n').map((l) => ({ type: 'paragraph', content: l ? [{ type: 'text', text: l }] : [] })) } : '');
    text.set(t);
  };
  /** The @ left as typed when its pick was closed with nothing, so it does not open again while it is edited. */
  let dismissed: number | null = null;
  const back = (at?: number) =>
    setTimeout(() => {
      ed.focus();
      if (at !== undefined) ed.run({ command: 'setTextSelection', pos: at });
    }, 60);
  const open = () => {
    const at = ed.suggestion('at');
    if (!at?.active || at.range.from === dismissed || untracked(picking)) return;
    const from = at.range.from;
    pick(
      {
        can: nameable,
        done: (es) => {
          // the @query as it is now (it may have been typed on), else where it was
          const now = ed.suggestion('at');
          const range = now?.active && now.range.from === from ? now.range : at.range;
          const chips = es.map(chipFor).filter((c): c is RichNodeJSON => !!c);
          ed.run({ command: 'chain', commands: [{ command: 'setTextSelection', pos: range.from, head: range.to }, { command: 'deleteSelection' }] });
          ed.insertContent(chips.flatMap((c) => [c, { type: 'text', text: ' ' }]));
          const caret = ed.selection.head;
          read();
          back(caret);
        },
        cancel: () => {
          dismissed = from;
          back();
        },
      },
      at.query ?? '',
    );
  };
  return {
    ed,
    composing,
    ime,
    /** What the chips name (kind:id), each once. */
    mentions: () => [...new Set(chipsIn(ed.getJSON()).chips.map((c) => c.key))],
    change: () => {
      const was = length;
      read();
      length = shown.length;
      // only what was just typed opens it: an @ typed, or pasted with its query
      if (length > was && !ed.composing) open();
    },
    /** The guide types a note's words whole, a letter more each time. */
    type: put,
    /** Emptied with the draft (feedback.ts reset). */
    clear: () => put(''),
  };
}
export type MentionEditor = ReturnType<typeof mentionEditor>;
