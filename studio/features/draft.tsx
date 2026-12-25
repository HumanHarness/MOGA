// What a message takes along sits in its words, as Cursor's and Tobs' composers have it: each quote and reference is a
// chip inside the text, where it was put, and Backspace deletes it as it deletes a character. The editor is NSH's rich
// text editor with one inline node of its own (the chip); the draft's quotes and references (store.ts) stay the truth
// of what is sent, and the chips follow them both ways: one added anywhere (a quote from the timeline, a drop) appears
// in the text, one deleted from the text leaves the draft.
import { DEFAULT_ICON } from '../ui/labels';
import { elementLook, layerName, refLook } from './labels';
import { cleanup, effect, Text, View } from 'nsh';
import { createRichEditor, defineExtension, history, RichEditorPlugin, suggestion, type RichEditorSession, type RichNodeJSON } from 'nsh/base';
import { Icon, type IconName, type Tone } from '../ui/icon';
import type { Example, Note, Quote, Ref } from '../api';
import { paletteOpen } from '../store';
import { ACTIONS, keysOf } from '../shortcuts';
import { SEND_KEYS, type EnterKey } from '../ui/send-keys';
import { heardKeyboard } from '../ui/keyboard';
import { t as tr } from 'nsh/i18n';

/** One thing that goes along with the message. */
export type Draft = { quote: Quote } | { ref: Ref };
/** What makes two drafts the same (the store's own test: a quote by its whole value, a reference by what it names). */
export const keyOf = (d: Draft) => ('quote' in d ? 'q:' + JSON.stringify(d.quote) : `r:${d.ref.kind}:${d.ref.scene ?? ''}:${d.ref.id}`);

/** The chip a reference shows as, with an icon for its kind; an element's is its own (refIcon). */
export const REF_ICON: Record<Exclude<Ref['kind'], 'layer'>, IconName> = {
  media: 'image',
  composition: DEFAULT_ICON,
  asset: 'shapes',
  component: 'component',
  scene: DEFAULT_ICON,
  track: 'layers',
  example: 'quote',
  note: 'feedback-pin',
  template: 'layout-template',
  reference: 'video',
  codebase: 'folder-code',
  code: 'file-code',
  document: 'file-text',
  token: 'swatch-book',
  rule: 'ruler',
};

/** m:ss, with a tenth when either end of the stretch is not on a whole second. */
export const clock = (t: number, tenth = !Number.isInteger(+t.toFixed(1))) => {
  const m = Math.floor(t / 60);
  const s = t - m * 60;
  return `${m}:${tenth ? s.toFixed(1).padStart(4, '0') : String(Math.round(s)).padStart(2, '0')}`;
};
/** A moment (0:04) or a stretch (0:04–0:06.5). */
export const span = (from?: number, to?: number) => {
  if (from === undefined) return undefined;
  if (to === undefined || to === from) return clock(from);
  const tenth = [from, to].some((t) => !Number.isInteger(+t.toFixed(1)));
  return `${clock(from, tenth)}–${clock(to, tenth)}`;
};
const named = (name: string, time?: string) => (time ? `${name} · ${time}` : name);
/** Nodes in their layer as a chip says them: layer › node, node (a node path is the layer's path, then the node's id). */
export const nodeWords = (paths: string[]) =>
  `${layerName(paths[0]!.slice(0, paths[0]!.lastIndexOf('/')))} › ${paths.map((p) => p.slice(p.lastIndexOf('/') + 1)).join(tr('common.list_sep'))}`;
/** The nodes a note is about in its layer, as the chip says them; none when it is about the layer itself. */
const nodeOf = (n: Note, composition: string) => {
  const own = (n.targets ?? []).flatMap((x) => ('node' in x && x.node.startsWith(`${composition}/`) ? [x.node.slice(composition.length + 1)] : []));
  return own.length ? nodeWords(own) : undefined;
};

/** A reference's icon: an element's as its composition has it (labels.ts elementLook), a composition's own, else its kind's. */
export const refIcon = (r: Pick<Ref, 'kind' | 'id' | 'composition'>): IconName =>
  r.kind === 'layer' ? elementLook(r.id, r.composition).icon : (refLook(r).icon ?? REF_ICON[r.kind]);

type ChipTone = 'neutral' | 'good' | 'bad';
export type ChipLook = { label: string; icon: IconName; tone: ChipTone; ink?: Tone };

/** A chip's words: what it is about (the element, else the asset or the composition) and when, if it is a part of it. */
export function lookOf(d: Draft, examples: Example[], notes: Note[]): ChipLook {
  if ('ref' in d) {
    // a sound in media/ shows as one
    const sound = d.ref.kind === 'media' && /\.(mp3|wav|m4a|aac|ogg|flac)$/i.test(d.ref.id);
    const look = refLook(d.ref);
    return {
      label: d.ref.label ?? d.ref.id,
      icon: sound ? 'music' : refIcon(d.ref),
      tone: 'neutral',
      ...(look.ink ? { ink: look.ink } : {}),
    };
  }
  const q = d.quote;
  if (q.kind === 'moment')
    return {
      label: named(
        `${q.nodes?.length ? nodeWords(q.nodes) : q.layers?.length === 1 ? q.layers[0]! : q.composition}${q.keys?.length ? ` · ${q.keys.map((k) => k.value).join(tr('common.list_sep'))}` : ''}`,
        span(q.t, q.to),
      ),
      icon: q.keys?.length ? 'diamond' : q.nodes?.length ? 'workflow' : 'scan',
      tone: 'neutral',
    };
  if (q.kind === 'example') {
    const e = examples.find((x) => x.id === q.id);
    if (!e) return { label: tr('quote.example', { id: q.id }), icon: 'quote', tone: 'neutral' };
    const what =
      e.layer ??
      e.track ??
      (e.scope === 'scene' ? e.scene : undefined) ??
      (e.reference ? (e.reference.split('/').pop() ?? e.reference) : (e.asset ?? e.composition ?? e.id));
    return { label: named(what!, span(e.from ?? e.t, e.to)), icon: e.verdict === 'good' ? 'thumbs-up' : 'thumbs-down', tone: e.verdict ?? 'neutral' };
  }
  if (q.kind === 'note') {
    const n = notes.find((x) => x.id === q.id);
    if (!n) return { label: tr('quote.note', { id: q.id }), icon: 'feedback-pin', tone: 'neutral' };
    const on = q.on
      ? (q.on
          .slice(q.on.indexOf(':') + 1)
          .split('/')
          .pop() ?? q.on)
      : '';
    return {
      label: named(
        (n.layer && nodeOf(n, q.composition)) ?? (n.layer && layerName(n.layer)) ?? (on || q.composition),
        n.on && !n.t && n.to === undefined ? '' : span(n.t, n.to),
      ),
      icon: 'feedback-pin',
      tone: n.verdict ?? 'neutral',
    };
  }
  const x = q.excerpt ?? '';
  return { label: x ? tr('quote.excerpt', { text: x.length > 16 ? x.slice(0, 16) + '…' : x }) : tr('quote.message'), icon: 'quote', tone: 'neutral' };
}

const BOX: Record<ChipTone, string> = { neutral: 'bg-surface-container-lowest', good: 'bg-good', bad: 'bg-bad' };
const INK: Record<ChipTone, string> = { neutral: 'text-foreground', good: 'text-good-foreground', bad: 'text-bad-foreground' };
const ICON_TONE: Record<ChipTone, Tone> = { neutral: 'muted-foreground', good: 'good-foreground', bad: 'bad-foreground' };

/** The chip node: an inline atom, its text `@label` when the message is read as words. */
export const ChipNode = defineExtension({
  name: 'chip',
  node: {
    group: 'inline',
    inline: true,
    atom: true,
    selectable: true,
    attrs: { key: { default: '' }, label: { default: '' }, icon: { default: 'quote' }, tone: { default: 'neutral' }, ink: { default: '' } },
    renderText: '@{label}',
  },
  addNodeView: () => (p) => {
    const a = p.node.attrs as { key: string } & ChipLook;
    return (
      <View
        class={`flex-row items-center gap-(--space-1) rounded-(--radius-sm) px-(--space-2) ${p.selected ? 'bg-primary-container' : BOX[a.tone]}`}
        style={{ height: 22 }}
        accessibilityLabel={tr('draft.quote', { label: a.label })}
        testID="draft-chip"
      >
        <Icon name={a.icon} size={16} tone={p.selected ? 'on-primary-container' : a.tone === 'neutral' && a.ink ? a.ink : ICON_TONE[a.tone]} />
        <Text
          class={`text-(length:--type-label-medium) leading-(--type-label-medium-line) font-medium ${p.selected ? 'text-on-primary-container' : INK[a.tone]}`}
        >
          {a.label}
        </Text>
      </View>
    );
  },
});

const KEYS = ['ArrowUp', 'ArrowDown', 'Enter', 'Tab'];

/** The palette's keys while the words are being typed: the web's editor keeps every key (the app's keymap does not hear
 * them), so the editor takes these and opens the palette; where the keymap hears them first, this changes nothing. */
function paletteKeys() {
  const p = new RichEditorPlugin('palette');
  p.capturing = true;
  const action = ACTIONS.find((a) => a.id === 'palette')!;
  // the person's own keys, from when they load and as they change (mod+k → Mod-k, as the editor writes it)
  effect(() => {
    const named = keysOf(action)
      .split('+')
      .map((k) => (k.length > 1 ? k[0].toUpperCase() + k.slice(1) : k))
      .join('-');
    p.captureKeys([named], () => paletteOpen.set(true));
  });
  return p;
}

/** The editor takes the Enter keys natively and says which one was pressed. */
function enterKeys(onEnter: (key: EnterKey) => void) {
  const enter = new RichEditorPlugin('moga.send').captureKeys([...SEND_KEYS], (key) => {
    const k = SEND_KEYS.find((x) => x === key);
    // Ctrl/⌘ or Alt with Enter: a keyboard of keys (the on-screen one has neither)
    if (k === 'Mod-Enter' || k === 'Alt-Enter') heardKeyboard();
    if (k) onEnter(k);
  });
  enter.capturing = true;
  return enter;
}

/** The words of a note (the selection toolbar's, 反馈's field): text and the chips of what it @-mentions and the skill
 * it /-names, undo, and the @ and / that open the palette to pick (say-mentions.tsx; no list of its own, so it takes no
 * keys); `onEnter` hears its Enter keys. */
export function noteEditor(onEnter: (key: EnterKey) => void): RichEditorSession {
  const enter = enterKeys(onEnter);
  // Escape is the app's (shortcuts.ts clear: 批注's toolbar closes first, then the pick goes), as it was in a plain
  // field: the editor would keep it for itself
  const escape = new RichEditorPlugin('moga.escape').captureKeys(['Escape'], () => ACTIONS.find((a) => a.id === 'clear')?.run());
  escape.capturing = true;
  return createRichEditor({
    extensions: [
      defineExtension({ name: 'doc', topNode: true, node: { content: 'paragraph+' } }),
      defineExtension({ name: 'paragraph', node: { group: 'block', content: 'inline*' } }),
      defineExtension({ name: 'text', node: { group: 'inline' } }),
      ChipNode,
      defineExtension({
        name: 'note-keys',
        priority: 10000,
        addProseMirrorPlugins: () => [escape, suggestion({ key: 'at', char: '@' }), suggestion({ key: 'slash', char: '/' }), enter],
      }),
    ],
    plugins: [history()],
  });
}

/** A file that is a picture, by its name. */
export const IMAGE = /\.(png|jpe?g|gif|webp|svg|avif)$/i;

/** How a chip reads in a note's words: a skill as /name, as the composer writes it; anything else as @name. */
const chipWord = (n: RichNodeJSON) => `${String(n.attrs?.key ?? '').startsWith('skill:') ? '/' : '@'}${String(n.attrs?.label ?? '')}`;

/** A note's words as text, each chip its @label or /skill (what the note says, and what a person reads back). */
export const textOf = (doc: RichNodeJSON) =>
  (doc.content ?? []).map((b) => (b.content ?? []).map((n) => (n.type === 'text' ? (n.text ?? '') : n.type === 'chip' ? chipWord(n) : '')).join('')).join('\n');

/** `does` after each `event` of the composer's editor. The editor tells of it a turn later, and by then the composer may
 * have gone with its panel, and its editor with it: nothing is done then. */
export function onEditor(ed: RichEditorSession, event: 'revision' | 'transaction', does: () => void) {
  let gone = false;
  cleanup(() => void (gone = true));
  ed.on(event, () => void (gone || does()));
}

/** The composer's editor: paragraphs of text and chips, undo, and the @ and / lists' triggers; `onEnter` hears its Enter keys. */
export function draftEditor(onEnter: (key: EnterKey) => void, recall?: RichEditorPlugin): RichEditorSession {
  const enter = enterKeys(onEnter);
  return createRichEditor({
    extensions: [
      defineExtension({ name: 'doc', topNode: true, node: { content: 'paragraph+' } }),
      defineExtension({ name: 'paragraph', node: { group: 'block', content: 'inline*' } }),
      defineExtension({ name: 'text', node: { group: 'inline' } }),
      ChipNode,
      // ahead of the core keymap the extensions bring, which would split the line on Enter itself
      defineExtension({
        name: 'composer-keys',
        priority: 10000,
        addProseMirrorPlugins: () => [
          // a path is part of an @ query (@teaser/endcard); while the list shows, the arrows, Enter and Tab are the
          // list's (the composer reads them from the suggestion's state)
          suggestion({ key: 'at', char: '@', captureKeys: KEYS }),
          suggestion({ key: 'slash', char: '/', captureKeys: KEYS }),
          // after the lists, which take Enter first while they show
          enter,
          ...(recall ? [recall] : []),
        ],
      }),
    ],
    plugins: [history(), paletteKeys()],
  });
}

/** ↑ and ↓, for bringing back what was sent before: taken from the caret only while `capturing` is on (nothing typed, or
 * what they brought back unchanged), so they move through the lines as ever otherwise. */
export function recallKeys(handler: (older: boolean) => void) {
  const p = new RichEditorPlugin('moga.recall').captureKeys(['ArrowUp', 'ArrowDown'], (key) => {
    // the arrows: a keyboard of keys (the on-screen one has none)
    heardKeyboard();
    handler(key === 'ArrowUp');
  });
  p.capturing = false;
  return p;
}

/** The chip node for a draft. */
export const chipOf = (d: Draft, look: ChipLook): RichNodeJSON => ({ type: 'chip', attrs: { key: keyOf(d), ...look } });

/** Each chip in a document with its position, and the document's end (where text typed last goes). */
export function chipsIn(doc: RichNodeJSON): { chips: { key: string; pos: number }[]; end: number; words: boolean } {
  const chips: { key: string; pos: number }[] = [];
  let pos = 0;
  let words = false;
  for (const block of doc.content ?? []) {
    let at = pos + 1;
    for (const n of block.content ?? []) {
      if (n.type === 'text') {
        const t = n.text ?? '';
        if (t.trim()) words = true;
        at += t.length;
      } else {
        if (n.type === 'chip') chips.push({ key: String(n.attrs?.key ?? ''), pos: at });
        at += 1;
      }
    }
    pos = at + 1;
  }
  return { chips, end: Math.max(1, pos - 1), words };
}

/** The words of a message without its chips (they go along as its quotes and references, shown as chips above it). */
export const wordsOf = (doc: RichNodeJSON) =>
  (doc.content ?? [])
    .map((b) =>
      (b.content ?? [])
        .map((n) => (n.type === 'text' ? (n.text ?? '') : ' '))
        .join('')
        .replace(/[ \t]+/g, ' ')
        .trim(),
    )
    .filter(Boolean)
    .join('\n');

/** Makes the chips in the text the drafts: drops the ones no longer in the draft, adds the new ones (at the caret while
 * the person is typing, else at the end). */
export function syncChips(ed: RichEditorSession, drafts: Draft[], look: (d: Draft) => ChipLook) {
  const want = new Map(drafts.map((d) => [keyOf(d), d]));
  const { chips } = chipsIn(ed.getJSON());
  // from the last, so the positions before stay where they are
  for (const c of [...chips].reverse())
    if (!want.has(c.key)) ed.run({ command: 'chain', commands: [{ command: 'setNodeSelection', pos: c.pos }, { command: 'deleteSelection' }] });
  const have = new Set(chips.map((c) => c.key));
  const missing = [...want.entries()].filter(([k]) => !have.has(k));
  if (!missing.length) return;
  if (!ed.isFocused) ed.run({ command: 'setTextSelection', pos: chipsIn(ed.getJSON()).end });
  for (const [, d] of missing) ed.insertContent([chipOf(d, look(d)), { type: 'text', text: ' ' }]);
}
