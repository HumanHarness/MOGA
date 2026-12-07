// @ in the feedback card's words, as the chat's composer has it: typing @ opens a list of what can be named (the
// elements on screen and in the composition, its scenes, other tabs, feedback, references and media: chat-mentions.ts
// mentionOptions, the ones that name a thing); a row picked puts @name in the words, and the note keeps what it named
// (`mentions`, kind:id), so an agent reading it over MCP knows which other element or stretch the person pointed at
// ("like @s2-stage's entrance").
import { cleanup, computed, keymap, signal, Text, untracked, View, type InputRef, type Signal } from 'nsh';
import { Button as Press } from 'nsh/base';
import type { Ref } from '../api';
import { composition } from '../store';
import { Icon } from '../ui/icon';
import { POINTER } from '../ui/cursors';
import { mentionOptions, type Option } from './chat-mentions';
import { paletteOpen } from '../store';
import { cancelPick, confirmPick, pickReq, refOfEntry, searchHi, searchItems, searchQuery } from './palette';
import type { Entry } from './palette-results';
import { protoVariant } from './proto-variant';

/** A thing named as the note keeps it: kind:id (an element as element:<composition>/<id>); none for what a note cannot
 * point at. */
export function mentionOf(r: Ref): string | null {
  if (r.kind === 'layer' || r.kind === 'scene') return `element:${r.composition ?? composition()}/${r.id}`;
  if (['composition', 'note', 'example', 'reference', 'media', 'asset'].includes(r.kind)) return `${r.kind}:${r.id}`;
  return null;
}

/** What was picked from the list while writing: its @name in the words, and what it names. */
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
/** What the list offers for a query: what a note can point at, at most 8. */
export const mentionChoices = (query: string): Option[] =>
  mentionOptions(query)
    .filter((o) => o.ref && mentionOf(o.ref))
    .slice(0, 8);

/** The words with the typed @query replaced by @name and a space, and where the caret goes. */
export function pickMention(text: string, caret: number, at: { from: number }, o: Option): { text: string; caret: number } {
  const name = (o.ref!.kind === 'note' || o.ref!.kind === 'example' ? (o.ref!.label ?? o.label) : o.label).replace(/\s+/g, '').slice(0, 24);
  picked.update((all) => [...all.filter((p) => p.name !== name), { name, mention: mentionOf(o.ref!)! }]);
  const put = `@${name} `;
  return { text: text.slice(0, at.from) + put + text.slice(caret), caret: at.from + put.length };
}

/** PROTOTYPE: several things picked at once: the typed @query replaced by @name @name and a space. */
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
 * @ for a field whose words are `text`: where its caret is (`caret`, fed by the field), what the list offers there
 * (`choices`, the highlighted one `hi`), taking one (`pick`), the send key (`enter`: the highlighted row while the list
 * shows, else `send`) and a change of the words (`change`: a line started while the list shows takes the row instead,
 * where Ctrl/⌘+Enter sends). `field` sets the caret after a pick.
 */
export function mentionField(text: Signal<string>, send: () => void) {
  let field: InputRef | undefined;
  const caret = signal(0);
  const at = computed(() => atQuery(text(), caret()));
  const dismissed = signal<number | null>(null);
  const choices = computed(() => (protoVariant() === 'now' && at() && dismissed() !== at()!.from ? mentionChoices(at()!.query) : []));
  // PROTOTYPE: an @ typed opens the search (A: the palette, C: beside the frame, B: in place, searching the words after
  // @ as they are typed); what it gives back goes in as @name @name. Called from the field's change.
  const proto = (v: string, c: number) => {
    const variant = untracked(protoVariant);
    const a = atQuery(v, c);
    const req = untracked(pickReq);
    // B searches what is typed after @; the @ gone (deleted, or a space typed), the search goes
    if (req?.variant === 'B') return a ? searchQuery().set(a.query) : cancelPick();
    if (variant === 'now' || !a || untracked(dismissed) === a.from || req) return;
    const from = a.from;
    searchQuery().set(variant === 'B' ? a.query : '');
    pickReq.set({
      variant,
      done: (es) => {
        const now = untracked(at) ?? { from, query: '' };
        if (!es.length) return dismissed.set(from);
        const next = insertMentions(untracked(text), untracked(caret), now, es);
        text.set(next.text);
        caret.set(next.caret);
        setTimeout(() => (field?.focus(), field?.setSelection(next.caret)), 60);
      },
      cancel: () => {
        dismissed.set(from);
        setTimeout(() => field?.focus(), 60);
      },
    });
    if (variant === 'A') paletteOpen.set(true);
  };
  // the highlighted row, in the list it was moved in: a new list starts at its best match
  const moved = signal<{ list: Option[]; i: number }>({ list: [], i: 0 });
  const hi = () => (moved().list === choices() ? moved().i : 0);
  let pickedAt = 0;
  const pick = (o = untracked(choices)[untracked(hi)]) => {
    const a = untracked(at);
    if (!o || !a) return;
    const next = pickMention(untracked(text), untracked(caret), a, o);
    pickedAt = Date.now();
    text.set(next.text);
    caret.set(next.caret);
    field?.setSelection(next.caret);
  };
  const move = (by: number) => {
    const n = untracked(choices).length;
    if (n) moved.set({ list: untracked(choices), i: (untracked(hi) + by + n) % n });
  };
  return {
    caret,
    choices,
    hi,
    pick,
    move,
    dismiss: () => dismissed.set(untracked(at)?.from ?? null),
    ref: (r: InputRef) => (field = r),
    enter: () => {
      if (untracked(pickReq)?.variant === 'B') return confirmPick(untracked(searchItems)[untracked(searchHi)]?.entry);
      if (untracked(choices).length) return pick();
      // the key that took a row may reach the field too: it does not send as well
      if (Date.now() - pickedAt > 250) send();
    },
    change: (v: string) => {
      const c = untracked(caret);
      const was = untracked(text);
      if (untracked(choices).length && v === `${was.slice(0, c)}\n${was.slice(c)}`) return pick();
      if (untracked(pickReq)?.variant === 'B' && v === `${was.slice(0, c)}\n${was.slice(c)}`)
        return confirmPick(untracked(searchItems)[untracked(searchHi)]?.entry);
      text.set(v);
      // where the caret lands after this change (typing moves it by what was added)
      const c2 = Math.max(0, Math.min(v.length, c + v.length - was.length));
      caret.set(c2);
      proto(v, c2);
    },
  };
}
export type MentionField = ReturnType<typeof mentionField>;

/** The list over the words while an @ is typed: each row its kind's icon, name and where; the highlighted one is what
 * the send key or Tab takes, the arrows move it and Escape closes the list (keys taken while it shows). */
export function MentionList(props: { m: MentionField }) {
  const m = props.m;
  cleanup(keymap.bind({ up: () => m.move(-1), down: () => m.move(1), tab: () => m.pick(), escape: m.dismiss }, { when: 'always', overFocused: true }));
  return (
    <View class="max-h-64 gap-(--space-1) overflow-hidden rounded-(--radius-lg) bg-surface-container-high p-(--space-3)" testID="say-mentions">
      {m.choices().map((o, i) => (
        <Press
          onPress={() => m.pick(o)}
          selected={i === m.hi()}
          class="flex-row items-center gap-(--space-3) rounded-(--radius-sm) px-(--space-3) py-(--space-2) hover:bg-accent selected:bg-secondary-container"
          style={{ cursor: POINTER }}
          accessibilityLabel={`@${o.label}`}
          testID={`say-mention-${o.key}`}
        >
          <Icon name={o.icon} size={16} tone="muted-foreground" />
          <Text class="shrink-0 text-(length:--type-body-medium) leading-(--type-body-medium-line) font-medium text-foreground">{o.label}</Text>
          <Text class="min-w-0 flex-1 truncate text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">{o.detail}</Text>
        </Press>
      ))}
    </View>
  );
}
