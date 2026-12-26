// @ in the feedback card's words: typing @ opens the palette to pick (palette.tsx pick), with the elements on screen at
// the playhead first and every card's picture, so a person sees what they name, and checks several at once; what is
// picked goes into the words as chips, each with its kind's icon and its name, as the chat's composer shows what a
// message takes along (draft.tsx), and Backspace deletes one as it deletes a character. The note keeps what each chip
// names (`mentions`, kind:id), so an agent reading it over MCP knows which other element or stretch the person pointed
// at ("like @s2-stage's entrance"); its words say @name where a chip was. / opens the same pick on the library's
// skills: the note keeps the skill as skill:<name> and its words say /name, and the agent the note is handed to works
// with that skill (docs/decisions/feedback.md#note-skill). A picture pasted into the words, or picked with +, comes into
// the library as the composer brings files in, and goes into the note as a chip, a reference the agent looks at.
import { cleanup, signal, untracked, type Signal } from 'nsh';
import { command, type RichNodeJSON } from 'nsh/base';
import type { Ref } from '../api';
import { refOfImport, type Imported } from './imports';
import { sendKey, shownComposition } from '../store';
import { imeGuard, sends } from '../ui/send-keys';
import { sendKeyNow } from '../ui/keyboard';
import { pick, picking, refOfEntry } from './palette';
import { iconOfEntry, inkOfEntry, type Entry } from './palette-results';
import { chipsIn, noteEditor, refIcon, textOf } from './draft';

/** A thing named as the note keeps it: kind:id (an element as element:<composition>/<id>, a node of a layer's graph
 * after it as #node/<node>, and one of its values as #node/<node>/<value>); none for what a note cannot point at. */
export function mentionOf(r: Ref): string {
  if (r.kind === 'layer' || r.kind === 'scene')
    return `element:${r.composition ?? shownComposition()}/${r.id}${r.node ? `#node/${r.node}${r.param ? `/${r.param}` : ''}` : ''}`;
  return `${r.kind}:${r.id}`;
}

/** What a note can name of what the palette finds: with @ what refOfEntry gives a reference for, with / a skill. */
const nameable = (e: Entry) => !!refOfEntry(e);
const isSkill = (e: Entry) => e.row?.kind === 'skill';
/** A skill as a chip: the note keeps skill:<name>, its words say /name. */
const skillChip = (name: string): RichNodeJSON => ({ type: 'chip', attrs: { key: `skill:${name}`, label: name, icon: 'slash', tone: 'neutral' } });

/** A picked thing as a chip: its name, its kind's icon and colour as the picker drew it; its key is what the note keeps
 * (kind:id). */
function chipFor(e: Entry): RichNodeJSON | null {
  if (isSkill(e)) return skillChip(e.row!.name);
  const ref = refOfEntry(e);
  if (!ref) return null;
  // the icon and colour its card had in the picker
  return { type: 'chip', attrs: { key: mentionOf(ref), label: e.title, icon: iconOfEntry(e), tone: 'neutral', ink: inkOfEntry(e) } };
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
  /** The @ or / left as typed when its pick was closed with nothing, so it does not open again while it is edited. */
  let dismissed: number | null = null;
  const back = (at?: number) =>
    setTimeout(() => {
      ed.focus();
      if (at !== undefined) ed.run({ command: 'setTextSelection', pos: at });
    }, 60);
  /** Puts chips in where the caret is, each followed by a space, and the caret after them. */
  const insert = (chips: RichNodeJSON[]) => {
    if (!chips.length) return;
    ed.insertContent(chips.flatMap((c) => [c, { type: 'text', text: ' ' }]));
    read();
    length = shown.length;
  };
  const open = () => {
    const key = ed.suggestion('at')?.active ? 'at' : ed.suggestion('slash')?.active ? 'slash' : null;
    const at = key ? ed.suggestion(key) : null;
    if (!key || !at?.active || at.range.from === dismissed || untracked(picking)) return;
    const from = at.range.from;
    pick(
      {
        can: key === 'at' ? nameable : isSkill,
        ...(key === 'slash' ? { chips: ['skill' as const] } : {}),
        done: (es) => {
          // the @query or /query as it is now (it may have been typed on), else where it was
          const now = ed.suggestion(key);
          const range = now?.active && now.range.from === from ? now.range : at.range;
          const chips = es.map(chipFor).filter((c): c is RichNodeJSON => !!c);
          ed.run({ command: 'chain', commands: [{ command: 'setTextSelection', pos: range.from, head: range.to }, { command: 'deleteSelection' }] });
          insert(chips);
          back(ed.selection.head);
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
      // only what was just typed opens it: an @ or / typed, or pasted with its query
      if (length > was && !ed.composing) open();
    },
    /** Types @ or / at the caret (the field's buttons), a space before it after a word, which opens its pick. */
    sign: (sign: '@' | '/') => {
      ed.focus();
      const head = ed.selection.head ?? 0;
      const before = head > 1 ? ed.textBetween(head - 1, head) : '';
      ed.insertContent((before && !/\s/.test(before) ? ' ' : '') + sign);
      const was = length;
      read();
      length = shown.length;
      if (length > was) open();
    },
    /** Files that came in (pasted, or picked with +): each as a chip at the caret, a skill as /name. */
    bring: async (got: Promise<Imported[]>) => {
      const all = await got;
      insert(
        all
          .map((x) => {
            if (x.kind === 'skill') return skillChip(x.name);
            const ref = refOfImport(x);
            return ref ? { type: 'chip', attrs: { key: mentionOf(ref), label: x.name, icon: refIcon(ref), tone: 'neutral' } } : null;
          })
          .filter((c): c is RichNodeJSON => !!c),
      );
    },
    /** The guide types a note's words whole, a letter more each time. */
    type: put,
    /** Emptied with the draft (feedback.ts reset). */
    clear: () => put(''),
  };
}
export type MentionEditor = ReturnType<typeof mentionEditor>;
