// The conversation: messages with what they quote and the tools the agent used, and a composer that takes quotes,
// @-mentions and /skills the way Tobs' composer does (the query after @ or / opens a list; picking one makes a chip).
import { batch, cleanup, computed, effect, Image, keymap, Scroll, signal, Text, untracked, View, type Signal, type ViewRef } from 'nsh';
import { viewable } from '../in-app';
import { Button as Press, command, RichEditor, setSuggestionOpen, type RichNodeJSON } from 'nsh/base';
import { Button, Hint, IconButton } from '../ui/button';
import { spot } from '../ui/spot';
import { Chip } from '../ui/chip';
import { space } from '../ui/shape';
import { Empty } from '../ui/surface';
import { Icon } from '../ui/icon';
import { base, stillInProject, fileUrl, rpc, outUrl, working } from '../api';
import {
  chat,
  shownComposition,
  error,
  focusRef,
  info,
  sessionsOpen,
  withTab,
  draftQuotes,
  draftRefs,
  draftSkill,
  prefill,
  asking,
  citing,
  paletteOpen,
  engines,
  examples,
  mention,
  references,
  send,
  skills,
  stop,
  shownNotes,
  opened,
  opening,
  sendKey,
} from '../store';
import { keepTyped, typedBefore, typedKey } from './typed-drafts';
import { viewOnlyNow } from './read-only';

import { ModelMenu } from './model-menu';
import { noteSent, sendWait } from './send-throttle';
import { sayLimit } from './model-limit';
import { ContextRing } from './context-ring';
import { chipOf, chipsIn, draftEditor, IMAGE, recallKeys, wordsOf, keyOf, lookOf, onEditor, syncChips, type Draft } from './draft';
import { fileOf } from './media-of';
import { importPaste, importFiles, importPaths, importPicked, refOfImport, toFeedback, type Imported } from './imports';
import { imeGuard, sends } from '../ui/send-keys';
import { sendKeyNow } from '../ui/keyboard';
import { keyboardLift } from '../ui/keyboard-lift';
import { Starters } from './starters';
import { frameOf } from './library-cover';
import { AssignmentBar } from './assignments';
import { KeySetup } from './providers';
import { SendButtons, sendDuring } from './held';
import { t as tr } from 'nsh/i18n';
import { bind, here, perScope, scoped } from '../scope';
import { phone } from './phone-mode';
import { AddFilesButton, Header, Sessions } from './chat-sessions';
import { FADE, FADING_EDGES, Messages, type Pane } from './chat-list';
import { PromptPeek } from './prompt-peek';
import { AlsoChip, DraftMoments } from './quote-group';
import { codeHits, codebases, mentionRows, mentionOptions, rank, tabTitle, type Option } from './chat-mentions';

/** Below this composer width the model shows its maker's mark alone (Tobs' ICON_ONLY). */
const MODEL_ICON_BELOW = 300;

/** Nothing can answer yet (the engines are known, and none is ready): the composer asks for a model service first. */
const needsModel = () => engines().length > 0 && !engines().some((e) => e.ok);
/** A model can answer (false while the engines are not known yet, so the starters do not flash in and out). */
const modelReady = () => engines().some((e) => e.ok);

/** Files dropped anywhere on the conversation, or pasted into the composer, come into the project's library (the project
 * is there already: a drop on the start screen makes one first), and each goes along as a reference to what it
 * became, a skill as /name. */
async function bring(got: Promise<Imported[]>) {
  const w = here();
  const current = stillInProject(w);
  const all = await got;
  if (!current()) return;
  w.run(() => {
    if (all.length) asking.set(null);
    for (const x of all) {
      if (x.kind === 'skill') draftSkill.set(x.name);
      else {
        const ref = refOfImport(x);
        if (ref) mention(ref);
      }
    }
  });
}
/** Files are held over the conversation. */
const over = scoped(false);

/** Over the whole conversation while files are held over it: where they go when let go. */
function DropCover() {
  return (
    <If when={over()}>
      <View class="absolute inset-0 items-center justify-center p-(--space-5)" style={{ pointerEvents: 'none' }} testID="chat-drop-cover">
        <View class="items-center gap-(--space-2) rounded-(--radius-xl) bg-primary-container px-(--space-6) py-(--space-5)">
          <Icon name="folder-input" size={24} tone="on-primary-container" />
          <Text class="text-center text-(length:--type-title-small) leading-(--type-title-small-line) font-medium text-on-primary-container">
            {tr('chat.drop_import')}
          </Text>
          <Text class="text-center text-(length:--type-body-small) leading-(--type-body-small-line) text-on-primary-container">{tr('chat.drop_library')}</Text>
        </View>
      </View>
    </If>
  );
}

/** One row of the @ or / list. Its option is the same key for as long as the row lives; what it shows follows the
 * option, so a list that narrows or fills in updates the rows it keeps instead of drawing them again. */
function SuggestionRow(props: { option: () => Option; index: () => number; selected: () => boolean; rows: ViewRef[]; onPick: (o: Option) => void }) {
  const o = props.option;
  // the guide's pointer picks an option the way a click does
  const at = spot(`option-${o().key}`, () => () => props.onPick(o()));
  return (
    <Press
      ref={(r: ViewRef) => {
        props.rows[props.index()] = r;
        at?.(r);
      }}
      onPress={() => props.onPick(o())}
      selected={props.selected()}
      class="flex-row items-center gap-(--space-3) rounded-(--radius-sm) px-(--space-3) py-(--space-2) hover:bg-accent selected:bg-secondary-container"
      accessibilityLabel={`@${o().file ? `${o().file!.name} ${o().file!.time ?? ''} ${o().detail}` : o().label}`}
      testID={`option-${o().key}`}
    >
      {o().file ? (
        <View class="w-16 items-center justify-center overflow-hidden rounded-(--radius-sm) bg-muted" style={{ aspectRatio: 16 / 9 }}>
          {o().thumb ? <Image src={viewable(o().thumb!)} class="h-full w-full object-cover" /> : <Icon name={o().icon} size={16} tone="muted-foreground" />}
        </View>
      ) : (
        <View class="w-8 items-center">
          <Icon name={o().icon} size={16} tone="muted-foreground" />
        </View>
      )}
      <View class="flex-1 gap-(--space-1)">
        {o().file ? (
          <View class="flex-row items-center gap-(--space-2)">
            <Chip label={o().file!.time ? `${o().file!.name} · ${o().file!.time}` : o().file!.name} icon={o().file!.icon} tone={o().verdict ?? 'neutral'} />
            {o().label ? (
              <Text class="flex-1 truncate text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">{o().label}</Text>
            ) : null}
          </View>
        ) : (
          <Text class="truncate text-(length:--type-body-medium) leading-(--type-body-medium-line) font-medium text-foreground">{o().label}</Text>
        )}
        <Text class="truncate text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">{o().detail}</Text>
      </View>
    </Press>
  );
}

function Composer() {
  // Enter sends or starts a new line, by the setting (Settings › Agent; on a touch screen with only the on-screen
  // keyboard, Return starts a line: keyboard.ts); an Enter an input method takes does neither
  const ime = imeGuard();
  // ↑ with nothing typed brings back what was sent before in this conversation, the newest first; ↓ goes back toward
  // the newest and then to what was there (as Tobs' composer does)
  const recall = recallKeys((older) => back(older));
  const ed = draftEditor((key) => {
    if (ed.composing || ime.active) return;
    if (sends(key, sendKeyNow(sendKey())) || (key === 'Alt-Enter' && busy())) void submit(key === 'Alt-Enter');
    else ed.run(command('splitBlock'));
  }, recall);
  cleanup(() => {
    ime.dispose();
    ed.dispose();
  });
  // the words typed, and whether any were (chips alone can be sent: what they point at is the message)
  const words = signal(false);
  // a word on its way through an input method shows in the field before it counts as typed
  const composing = signal(false);
  const hint = () => (chat()?.messages.length ? tr('chat.placeholder') : tr('chat.placeholder_start'));
  const skill = draftSkill;
  // an orchestrator takes the next message while it works: the server answers them in turn
  const busy = computed(() => !!chat() && working(chat()!) && !chat()?.orchestrator);
  // everything that goes along, each a chip in the text
  const drafts = computed<Draft[]>(() => [...draftQuotes().map((q) => ({ quote: q })), ...draftRefs().map((r) => ({ ref: r }))]);
  // a moment picked is a group of chips above the words (quote-group.tsx); the rest are chips in them, where they were put
  const inWords = computed(() => drafts().filter((d) => !('quote' in d && d.quote.kind === 'moment')));
  const look = (d: Draft) => lookOf(d, untracked(examples), shownNotes());
  effect(() => {
    const ds = inWords();
    untracked(() => syncChips(ed, ds, look));
  });
  // words handed over from elsewhere (store.ts prefill) go in at the end, with the caret after them
  effect(() => {
    const t = prefill();
    if (t === null) return;
    untracked(() => {
      prefill.set(null);
      ed.focus();
      ed.run({ command: 'setTextSelection', pos: chipsIn(ed.getJSON()).end });
      ed.insertContent(t);
      changed();
    });
  });
  // the chips at the last change: one gone from the text since was deleted there, and leaves the draft
  let shown = new Set<string>();
  const changed = () => {
    const now = chipsIn(ed.getJSON());
    const keys = new Set(now.chips.map((c) => c.key));
    const gone = [...shown].filter((k) => !keys.has(k));
    shown = keys;
    words.set(now.words);
    if (gone.length)
      batch(() => {
        draftQuotes.update((all) => all.filter((q) => !gone.includes(keyOf({ quote: q }))));
        draftRefs.update((all) => all.filter((r) => !gone.includes(keyOf({ ref: r }))));
      });
    follow();
    keepTyped(key(), ed.getJSON());
    recallable();
  };
  // the words typed so far come back with the composer, and go with the conversation they were typed in
  const key = computed(typedKey);
  const put = (doc: RichNodeJSON | string) => {
    ed.setContent(doc);
    untracked(() => syncChips(ed, inWords(), look));
    ed.run({ command: 'setTextSelection', pos: chipsIn(ed.getJSON()).end });
    changed();
  };
  // what was sent here, the newest first, each once
  const sent = computed(() => {
    const out: string[] = [];
    for (const m of [...(chat()?.messages ?? [])].reverse())
      if (m.role === 'user' && m.text.trim() && !m.text.startsWith('/') && out.at(-1) !== m.text.trim()) out.push(m.text.trim());
    return out;
  });
  let cursor: { index: number; text: string; saved: RichNodeJSON } | undefined;
  const recallable = () => {
    const w = wordsOf(ed.getJSON());
    const on = !untracked(options).length && (cursor ? w === cursor.text : !w && untracked(sent).length > 0);
    if (!on && cursor && w !== cursor.text) cursor = undefined;
    recall.capturing = on;
  };
  const back = (older: boolean) => {
    const active = cursor && wordsOf(ed.getJSON()) === cursor.text ? cursor : undefined;
    if (!active && (!older || words())) return;
    const index = (active?.index ?? -1) + (older ? 1 : -1);
    if (index < 0) {
      const saved = active!.saved;
      cursor = undefined;
      return put(saved);
    }
    const entry = sent()[index];
    if (entry === undefined) return;
    const saved = active?.saved ?? ed.getJSON();
    const chips = (ed.getJSON().content ?? []).flatMap((b) => (b.content ?? []).filter((n) => n.type === 'chip'));
    const lines = entry.split('\n');
    ed.setContent({
      type: 'doc',
      content: lines.map((l, i) => ({
        type: 'paragraph',
        content: [...(i === 0 ? chips : []), ...(l ? [{ type: 'text', text: (i === 0 && chips.length ? ' ' : '') + l }] : [])],
      })),
    });
    cursor = { index, text: wordsOf(ed.getJSON()), saved };
    ed.run({ command: 'setTextSelection', pos: chipsIn(ed.getJSON()).end });
    changed();
  };
  // the @ or / being typed just before the caret (Tobs: activeMentionQuery, activeSkillQuery)
  const active = signal<{ sign: string; query: string; from: number; to: number } | null>(null);
  const follow = () => {
    const at = ed.suggestion('at');
    const slash = ed.suggestion('slash');
    const s = at?.active ? { sign: '@', st: at } : slash?.active ? { sign: '/', st: slash } : null;
    setActive(s ? { sign: s.sign, query: s.st.query ?? '', from: s.st.range.from, to: s.st.range.to } : null);
  };
  // the palette's Shift+Enter: at the caret when the composer had the focus as the palette opened, else at the end;
  // the composer keeps the focus either way, to type on
  let hadFocus = false;
  effect(() => {
    if (paletteOpen()) hadFocus = untracked(() => ed.isFocused);
  });
  effect(() => {
    const ref = citing();
    if (!ref) return;
    untracked(() => {
      citing.set(null);
      ed.focus();
      if (!hadFocus) ed.run({ command: 'setTextSelection', pos: chipsIn(ed.getJSON()).end });
      hadFocus = false;
      const d = { ref };
      if (!chipsIn(ed.getJSON()).chips.some((c) => c.key === keyOf(d))) ed.insertContent([chipOf(d, look(d)), { type: 'text', text: ' ' }]);
      mention(ref);
      changed();
    });
  });
  // the list is always that of what is typed, with the best match highlighted: Enter takes its first row however soon it
  // comes. Only the server's search of the code waits for a pause in the typing.
  const query = signal<{ sign: string; query: string } | null>(null);
  let wait: ReturnType<typeof setTimeout> | undefined;
  cleanup(() => clearTimeout(wait));
  function setActive(a: { sign: string; query: string; from: number; to: number } | null) {
    active.set(a);
    const cur = untracked(query);
    if (cur?.sign === a?.sign && cur?.query === a?.query) return;
    setQuery(a && { sign: a.sign, query: a.query });
  }
  // the codebases when the @ list opens, and the files matching each query as it narrows (the last answer asked wins)
  let open = false;
  let latest = '';
  const setQuery = bind((a: { sign: string; query: string } | null) => {
    query.set(a);
    const at = !!a && a.sign === '@';
    if (at && !open) {
      const setCodebases = codebases.set;
      void rpc('list_codebases', {}).then(setCodebases, () => setCodebases([]));
      const setRows = mentionRows.set;
      void rpc('browse', { deep: true, kind: ['composition', 'document', 'rule', 'component', 'token'] }).then(
        (r) => setRows(r.items),
        () => setRows([]),
      );
    }
    open = at;
    latest = at ? a!.query.trim() : '';
    clearTimeout(wait);
    if (!latest) return codeHits.set([]);
    wait = setTimeout(searchCode, 120);
  });
  const searchCode = bind(() => {
    const q = latest;
    const setHits = codeHits.set;
    void rpc('browse', { kind: ['code'], q }).then(
      (r) => latest === q && setHits(r.items.slice(0, 8)),
      () => latest === q && setHits([]),
    );
  });
  const dismissed = signal('');
  const options = computed<Option[]>(() => {
    const a = query();
    if (!a || dismissed() === `${a.sign}${a.query}`) return [];
    if (a.sign === '/')
      return rank(
        skills()
          .filter((s) => `${s.name} ${s.description}`.toLowerCase().includes(a.query.toLowerCase()))
          .map((s) => ({
            key: 'skill:' + s.name,
            label: '/' + s.name,
            detail: s.description,
            group: tr('chat.g.skills'),
            icon: 'slash' as const,
            skill: s.name,
          })),
        a.query,
      );
    return mentionOptions(a.query);
  });
  // the highlighted row: the one the arrows moved to, kept as rows come in from the server, until something else is typed
  const moved = signal<{ query: ReturnType<typeof query>; key: string } | null>(null);
  const hi = () => {
    const m = moved();
    const at = m?.query === query() ? options().findIndex((o) => o.key === m?.key) : 0;
    return Math.max(0, at);
  };
  const listOpen = computed(() => options().length > 0);
  // the list's rows with a head before each group, keyed so a row is kept while the list narrows
  const cells = computed(() =>
    options().flatMap((o, i, all): { key: string; head?: string; i?: number }[] => [
      ...(o.group !== all[i - 1]?.group ? [{ key: `head:${o.group}:${o.key}`, head: o.group }] : []),
      { key: o.key, i },
    ]),
  );
  // the arrows are the list's while it shows, and bring back what was sent only when it does not (the editor plugin
  // decides before the key reaches us, so its flag is kept in step)
  effect(() => {
    listOpen();
    sent();
    untracked(recallable);
  });
  let typedIn = '';
  effect(() => {
    const k = key();
    if (k === typedIn) return;
    const from = typedIn;
    typedIn = k;
    cursor = undefined;
    untracked(() => put(typedBefore(from, k, ed.getJSON()) ?? ''));
  });
  // picking takes the typed @query out and puts the chip where it was
  const pick = (o: Option) => {
    const a = active();
    if (!a) return;
    ed.run({ command: 'chain', commands: [{ command: 'setTextSelection', pos: a.from, head: a.to }, { command: 'deleteSelection' }] });
    if (o.ref) {
      const ref = { ...o.ref, label: o.ref.label ?? (o.file ? (o.file.time ? `${o.file.name} · ${o.file.time}` : o.file.name) : o.label) };
      const d = { ref };
      if (!chipsIn(ed.getJSON()).chips.some((c) => c.key === keyOf(d))) ed.insertContent([chipOf(d, look(d)), { type: 'text', text: ' ' }]);
      mention(ref);
    }
    if (o.skill) skill.set(o.skill);
    o.run?.();
    setActive(null);
  };
  // the highlighted row stays in sight: the list scrolls as little as it must to show it
  const rows: ViewRef[] = [];
  const move = (by: number) => {
    moved.set({ query: query(), key: options()[(hi() + by + options().length) % options().length]!.key });
    rows[hi()]?.reveal({ vertical: 'nearest' });
  };
  // while the list is open, the arrows move the highlight and Enter or Tab takes it: the editor hands those keys to the
  // list (its suggestion's state counts them) only while there is a list to take them; Escape closes it there
  effect(() => {
    const open = listOpen();
    const a = active();
    if (!a) return;
    untracked(() => ed.run(setSuggestionOpen(open, a.sign === '@' ? 'at' : 'slash')));
  });
  // the desktops hand the keys to the app's keymap first; the web's editor keeps them and counts them instead
  effect(() => {
    if (!listOpen()) return;
    return keymap.bind(
      {
        up: () => move(-1),
        down: () => move(1),
        enter: () => pick(options()[hi()]!),
        tab: () => pick(options()[hi()]!),
        escape: () => {
          const a = query();
          if (a) dismissed.set(`${a.sign}${a.query}`);
        },
      },
      { when: 'always', overFocused: true },
    );
  });
  // where the editor lets Enter through while the list is open (the web's, and macOS's Return), it splits the line and
  // the list closes with nothing taken: the split is taken back and the highlighted row taken in its place
  const lines = () => ed.doc.content?.length ?? 0;
  let listed: { a: NonNullable<ReturnType<typeof active>>; o: Option; lines: number } | null = null;
  const snap = () => {
    const at = ed.suggestion('at');
    const slash = ed.suggestion('slash');
    const st = at?.active ? { sign: '@', st: at } : slash?.active ? { sign: '/', st: slash } : null;
    const o = options()[hi()];
    listed = st && o ? { a: { sign: st.sign, query: st.st.query ?? '', from: st.st.range.from, to: st.st.range.to }, o, lines: lines() } : null;
  };
  // the list fills in after the typing (its rows come a moment later), so it is noted again as it changes
  effect(() => {
    options();
    hi();
    untracked(snap);
  });
  onEditor(ed, 'revision', () => {
    const was = listed;
    const caret = ed.selection.head ?? -1;
    if (was && lines() === was.lines + 1 && caret === was.a.to + 2 && ed.textBetween(was.a.from, was.a.to) === `${was.a.sign}${was.a.query}`) {
      listed = null;
      ed.run({ command: 'chain', commands: [{ command: 'setTextSelection', pos: was.a.to, head: caret }, { command: 'deleteSelection' }] });
      setActive(was.a);
      return pick(was.o);
    }
    snap();
  });
  let counted = 0;
  onEditor(ed, 'transaction', () => {
    const st = ed.suggestion('at')?.active ? ed.suggestion('at') : ed.suggestion('slash');
    if (!st?.active || st.keyCount === counted) return void (counted = st?.keyCount ?? 0);
    counted = st.keyCount;
    if (!options().length) return;
    if (st.lastKey === 'ArrowUp') move(-1);
    else if (st.lastKey === 'ArrowDown') move(1);
    else if (st.lastKey === 'Enter' || st.lastKey === 'Tab') pick(options()[hi()]!);
  });
  const sendable = () => words() || !!skill() || drafts().length > 0;
  const submit = async (queue = false) => {
    // said to the conversation asked for, not the one still showing; one that could not be opened leaves the words here
    if (opening())
      try {
        await opened();
      } catch {
        return;
      }
    // what is typed stays while a model is set up above, and goes once one is; while the agent answers it steers it
    if (!sendable() || needsModel()) return;
    // faster than a person writes: held back, the words kept (send-throttle.ts)
    const wait = sendWait();
    if (wait) return error.set(tr('chat.too_fast', { s: Math.ceil(wait / 1000) }));
    noteSent();
    // the words; the chips go along as the message's quotes and references (chips alone send no words of their own)
    const t = wordsOf(ed.getJSON());
    const s = skill();
    shown = new Set();
    asking.set(null);
    ed.setContent('');
    words.set(false);
    cursor = undefined;
    keepTyped(key(), null);
    skill.set('');
    await (busy() ? sendDuring(t || `/${s}`, s || undefined, queue) : send(t || (s ? `/${s}` : ''), s || undefined));
    sayLimit();
  };
  // the composition a message carries as it is now: the open tab's while it goes along, else the conversation's own, else
  // the one a new conversation starts on; none, and it carries the project
  const alsoOn = () => (withTab() && focusRef()?.kind === 'composition' && focusRef()!.id) || (chat() ? chat()!.composition : shownComposition()) || undefined;
  // @ or / from the buttons: the sign goes in at the caret (after a space), which opens its list as typing it would
  const insert = (sign: string) => {
    ed.focus();
    const { end } = chipsIn(ed.getJSON());
    const before = ed.textBetween(Math.max(0, end - 1), end);
    ed.insertContent((before && !/\s/.test(before) ? ' ' : '') + sign);
  };
  // how wide the composer is, which says how much its buttons may say
  const boxWidth = signal(Infinity);
  return (
    <View class="gap-(--space-3) p-(--space-4)" testID="composer-area">
      {/* a starter that needs the person's own files: a place to let them go, or to pick them; each comes into the
          project's media and goes along as a chip, as a drop anywhere on the composer does */}
      <If when={asking()}>
        <View
          class={`items-center gap-(--space-2) rounded-(--radius-lg) p-(--space-4) ${over() ? 'bg-primary-container' : 'bg-surface-container-high'}`}
          testID="composer-drop-zone"
        >
          <View class="absolute right-(--space-1) top-(--space-1)">
            <IconButton icon="x" label={tr('chat.drop_zone_close')} size="sm" onPress={() => asking.set(null)} testID="drop-zone-close" />
          </View>
          <Icon name="folder-input" size={24} tone={over() ? 'on-primary-container' : 'muted-foreground'} />
          <Text class="text-center text-(length:--type-label-large) leading-(--type-label-large-line) font-medium text-foreground">
            {tr('chat.drop_zone', { what: asking() ?? '' })}
          </Text>
          <Text class="text-center text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">{tr('chat.drop_zone_body')}</Text>
          <View class="flex-row gap-(--space-2)">
            <Button
              label={tr('chat.drop_zone_pick')}
              icon="folder-open"
              variant="tonal"
              size="sm"
              onPress={() => void bring(importPicked(toFeedback()))}
              testID="drop-zone-pick"
            />
            <Button label={tr('chat.drop_zone_at')} icon="at-sign" variant="text" size="sm" onPress={() => insert('@')} testID="drop-zone-at" />
          </View>
        </View>
      </If>
      {/* nothing can answer yet: a model service and its key, set up right here rather than in Settings */}
      <If when={needsModel()}>
        <KeySetup />
      </If>
      <If when={listOpen()}>
        <Scroll class="max-h-96 rounded-(--radius-lg) bg-surface-container-high" contentClass="gap-(--space-1) p-(--space-2)" testID="suggestions">
          {/* keyed by option: a row is drawn once and kept while the list narrows, its highlight and contents updated in place */}
          <Each of={cells()} key={(c) => c.key}>
            {(c) =>
              c().head !== undefined ? (
                <Text class="px-(--space-4) pb-(--space-1) pt-(--space-2) text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">
                  {c().head}
                </Text>
              ) : (
                <SuggestionRow option={() => options()[c().i!]!} index={() => c().i!} selected={() => c().i === hi()} rows={rows} onPick={pick} />
              )
            }
          </Each>
        </Scroll>
      </If>
      {/* one rounded box is the field: the open tab and the skill, the words with their chips, then @, /, the model and send */}
      <View
        ref={spot('composer-box')}
        class={`gap-(--space-1) rounded-(--radius-lg) p-(--space-2) ${over() ? 'bg-primary-container' : 'bg-muted'}`}
        onLayout={bind((e) => boxWidth.set(e.bounds.size.width))}
        testID="composer-box"
      >
        <Previews drafts={drafts()} />
        <DraftMoments chat={chat()?.id} />
        {/* 交给内置 Agent puts the batch here, which reads as sent until this says it is not */}
        <If when={draftQuotes().some((q) => q.kind === 'note')}>
          <Text
            class="px-(--space-2) pt-(--space-2) text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground"
            testID="draft-unsent"
          >
            {tr('feedback.in_composer')}
          </Text>
        </If>
        <View class="flex-row flex-wrap gap-(--space-2) px-(--space-2) pt-(--space-2)" testID="draft-chips">
          <If when={focusRef()}>
            <PromptPeek mention={focusRef()!} chat={chat()?.id} composition={focusRef()!.kind === 'composition' ? focusRef()!.id : undefined} off={!withTab()}>
              <Chip
                label={
                  withTab()
                    ? tr('chat.looking_at', { name: tabTitle(focusRef()!.kind, focusRef()!.id) })
                    : tr('chat.not_including', { name: tabTitle(focusRef()!.kind, focusRef()!.id) })
                }
                icon="app-window"
                selected={withTab()}
                onPress={() => withTab.set(!withTab())}
                testID="tab-context"
              />
            </PromptPeek>
          </If>
          <AlsoChip composition={alsoOn()} quotes={draftQuotes()} refs={draftRefs()} />
          {skill() ? <Chip label={`/${skill()}`} icon="slash" tone="primary" onRemove={() => skill.set('')} /> : null}
        </View>
        <View
          ref={spot('composer', undefined, {
            value: () => ed.getText(),
            // the guide types a message whole, a letter more each time: the chips stay in front of it
            type: (t) => {
              const kept = (ed.getJSON().content ?? []).flatMap((b) => (b.content ?? []).filter((n) => n.type === 'chip'));
              const words = t ? [{ type: 'text', text: (kept.length ? ' ' : '') + t }] : [];
              ed.setContent({ type: 'doc', content: [{ type: 'paragraph', content: [...kept, ...words] }] });
              changed();
            },
            // a key at the caret, as typed: an @ opens its list, a pick leaves its chip in the words
            key: (ch) => {
              ed.focus();
              ed.insertContent(ch);
              changed();
            },
          })}
        >
          <RichEditor
            editor={ed}
            // a conversation not started yet says files can come in too (a drop anywhere, a paste, or +). On a phone it
            // is one line, cut short, drawn over the editor below: height is what a phone has least of
            placeholder={phone() ? null : hint()}
            accessibilityLabel={tr('chat.message_agent')}
            onChange={changed}
            onSelectionChange={follow}
            onCompositionChange={(e) => {
              ime.change(e.composing);
              composing.set(e.composing);
            }}
            onPasteFiles={(e) => void bring(importPaste(e.paste.files, e.paste.uris, toFeedback()))}
            class="max-h-60 min-h-10 px-(--space-2) pt-(--space-3) pb-(--space-1)"
            classes={{ content: 'text-(length:--type-body-medium) leading-(--type-body-medium-line) text-foreground', placeholder: 'text-muted-foreground' }}
            testID="composer"
          />
          <If when={phone() && !words() && !drafts().length && !composing()}>
            <Text
              class="absolute inset-x-0 top-0 truncate px-(--space-2) pt-(--space-3) text-(length:--type-body-medium) leading-(--type-body-medium-line) text-muted-foreground"
              style={{ pointerEvents: 'none' }}
              testID="composer-hint"
            >
              {hint()}
            </Text>
          </If>
        </View>
        <View class="flex-row items-center gap-(--space-1)">
          {/* files come in here as they do dropped anywhere on the conversation or pasted: into the project's library,
              and along with the message as chips */}
          <AddFilesButton onPick={(got) => void bring(got)} />
          <IconButton icon="at-sign" label={tr('chat.mention')} size="sm" onPress={() => insert('@')} testID="composer-at" />
          <IconButton icon="slash" label={tr('chat.use_skill')} size="sm" onPress={() => insert('/')} testID="composer-slash" />
          <View class="flex-1" />
          {/* how full the conversation's context is (and what it cost so far): pressed, what fills it */}
          <ContextRing testID="context-ring" />
          {/* a long model name gives way (truncated) before the send button does; with no room, its mark alone */}
          <View class="min-w-0 shrink">
            <ModelMenu compact={boxWidth() < MODEL_ICON_BELOW} label={tr('chat.model')} testID="engine-pick" />
          </View>
          <SendButtons busy={busy()} disabled={!sendable() || needsModel()} onSend={() => void submit()} onStop={stop} />
        </View>
      </View>
    </View>
  );
}

/** Frames of compositions asked for a preview: by composition and time, the still's path once rendered. */
const stills = perScope(() => new Map<string, Signal<string | undefined>>());
function stillOf(composition: string, t: number): string | undefined {
  const k = JSON.stringify([base(), composition, t]);
  const cache = stills();
  const got = cache.get(k);
  if (got) return got();
  const file = signal<string | undefined>(undefined);
  cache.set(k, file);
  // perf: once per still (by project, composition and time)
  // a chip's picture: kept as a cover (ops/covers.ts), at a card's width
  void rpc('still', { composition, t: [t], cover: true, width: 640 }, here())
    .then(([f]) => file.set(f?.file))
    .catch(() => undefined);
  return file();
}
/** What a draft looks like, when it is something to see (a picture's address, '' when it is not): a mark's frame, an
 * image, a frame of a reference video or of a composition. */
function previewOf(d: Draft): string {
  const comp = (name: string) => info()?.compositions.find((c) => c.name === name);
  const still = (id: string) => {
    const f = examples().find((x) => x.id === id)?.still;
    return f ? fileUrl(f) : '';
  };
  if ('quote' in d) {
    const q = d.quote;
    if (q.kind === 'example') return still(q.id);
    if (q.kind === 'note' && q.on) return q.on.startsWith('media:') && IMAGE.test(q.on) ? fileUrl(q.on.slice(6)) : '';
    if (q.kind === 'moment' || q.kind === 'note') {
      const t = q.kind === 'moment' ? q.t : shownNotes().find((n) => n.id === q.id)?.t;
      const f = t !== undefined ? stillOf(q.composition, t) : undefined;
      return f ? outUrl(f) : '';
    }
    return '';
  }
  const r = d.ref;
  if (r.kind === 'example') return still(r.id);
  if (r.kind === 'media' && IMAGE.test(fileOf(r.id))) return fileUrl(fileOf(r.id));
  // a frame of it, as the library shows it: the phone app's video view cannot load the video from the engine page
  // (http://moga.app is no address on the network), so the box stayed empty there
  if (r.kind === 'reference') {
    const v = references().find((x) => x.id === r.id || x.path === r.id);
    return frameOf({ kind: 'reference', name: v?.path ?? r.id, title: '', detail: '', folder: '', tags: [], duration: v?.duration });
  }
  if (r.kind === 'composition' && comp(r.id)) {
    const f = stillOf(r.id, Math.min(2, (comp(r.id)?.duration ?? 4) / 2));
    return f ? outUrl(f) : '';
  }
  return '';
}
/** Over the words, the things one can see that go along (images, videos, frames of compositions), one row that
 * scrolls sideways when there are more than fit; the rest (an element, a skill, a file of code) is its chip alone. */
function Previews(props: { drafts: Draft[] }) {
  const hasPictures = computed(() => props.drafts.some((d) => !!previewOf(d)));
  return (
    <If when={hasPictures()}>
      <Scroll horizontal class="px-(--space-1) pt-(--space-1)" contentClass="flex-row gap-(--space-2)" testID="draft-previews">
        <Each of={props.drafts} key={keyOf}>
          {(d) => (
            <If when={previewOf(d())}>
              <View
                class="w-24 overflow-hidden rounded-(--radius) bg-surface-container-high"
                style={{ aspectRatio: 16 / 9 }}
                tooltip={<Hint>{lookOf(d(), examples(), shownNotes()).label}</Hint>}
                testID="draft-preview"
              >
                <Image src={viewable(previewOf(d()))} class="absolute inset-0 h-full w-full object-cover" />
              </View>
            </If>
          )}
        </Each>
      </Scroll>
    </If>
  );
}

export function ChatPane() {
  const pane: Pane = { overlay: signal(0), away: signal(false), toEnd: () => {} };
  const keyboard = keyboardLift();
  return (
    <View
      class="flex-1"
      onFileDragEnter={() => over.set(true)}
      onFileDragLeave={() => over.set(false)}
      onFileDrop={(e) => {
        over.set(false);
        void bring(e.files.length ? importFiles(e.files, toFeedback()) : importPaths(e.uris, toFeedback()));
      }}
      testID="chat-pane"
    >
      <Header />
      <AssignmentBar />
      <If when={!sessionsOpen()} else={<Sessions />}>
        <View class="flex-1 overflow-hidden" ref={keyboard.ref} onLayout={bind(keyboard.onLayout)}>
          <If
            when={chat()?.messages.length}
            else={
              <Scroll
                class="flex-1"
                fadingEdgeLength={FADING_EDGES}
                contentClass="gap-(--space-5) px-(--space-5)"
                contentStyle={{ paddingBottom: FADE + pane.overlay() }}
                testID="chat-empty"
              >
                <Empty icon="chat-spark" title={tr('chat.empty')} body={tr('chat.empty_body')} />
                {/* only once a model can answer: until then the composer asks for one, and nothing else competes with it */}
                <If when={modelReady()}>
                  <Starters />
                </If>
              </Scroll>
            }
          >
            <Messages pane={pane} />
          </If>
          {/* the composer floats over the list's end; 回到底部 floats just above it on the right, a round tonal icon
              button (M3 Expressive) over the list, as Tobs' jump button does */}
          <If when={pane.away()}>
            <View class="absolute right-(--space-5)" style={{ bottom: pane.overlay() + space('space-3') }}>
              <IconButton icon="chevron-down" label={tr('chat.to_end')} variant="tonal" onPress={() => pane.toEnd()} testID="to-end" />
            </View>
          </If>
          {/* over an on-screen keyboard it stands on the keyboard's top edge: the room it leaves under it is counted in
              the overlay, so the list's last message and 回到底部 rise with it (ui/keyboard-lift.ts) */}
          <View class="absolute inset-x-0 bottom-0" style={{ paddingBottom: keyboard.lift() }} onLayout={bind((e) => pane.overlay.set(e.bounds.size.height))}>
            {/* a project opened from a public link is there to view: nothing to ask of it (public-share.tsx); nor of one
                this device only views while it is edited on another (a reader, cloud-sync.tsx readerNow) */}
            <If
              when={!viewOnlyNow()}
              else={
                <Text
                  class="p-(--space-4) text-center text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground"
                  testID="composer-view-only"
                >
                  {tr(info()?.view ? 'public.view_chat' : 'cloud.reader_chat')}
                </Text>
              }
            >
              <Composer />
            </If>
          </View>
        </View>
      </If>
      <DropCover />
    </View>
  );
}
