// The conversation: messages with what they quote and the tools the agent used, and a composer that takes quotes,
// @-mentions and /skills the way Tobs' composer does (the query after @ or / opens a list; picking one makes a chip).
import { batch, cleanup, computed, effect, Image, keymap, Scroll, signal, Text, untracked, Video, View, type ScrollRef, type Signal, type ViewRef } from 'nsh';
import { viewable } from '../in-app';
import { Button as Press, command, RichEditor, setSuggestionOpen, type RichNodeJSON } from 'nsh/base';
import { Button, IconButton } from '../ui/button';
import { spot } from '../ui/spot';
import { Chip } from '../ui/chip';
import { space } from '../ui/shape';
import { Empty } from '../ui/surface';
import { Icon } from '../ui/icon';
import { base, fileUrl, op, outUrl, working, type Codebase } from '../api';
import {
  chat,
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
  send,
  skills,
  stop,
  timeline,
  sendKey,
  keepTyped,
  typedKey,
  typedOf,
} from '../store';

import { ModelMenu } from './model-menu';
import { noteSent, sendWait } from './send-throttle';
import { sayLimit } from './model-limit';
import { ContextRing } from './context-ring';
import { chipOf, chipsIn, draftEditor, recallKeys, wordsOf, keyOf, lookOf, syncChips, type Draft } from './draft';
import { importBytes, importFiles, importPaths, importPicked, refOfImport, type Imported } from './imports';
import { imeGuard, sends } from '../ui/send-keys';
import { Starters } from './starters';
import { AssignmentBar } from './assignments';
import { KeySetup } from './providers';
import { SendButtons, sendDuring } from './held';
import { t as tr } from 'nsh/i18n';
import { bind, here, perScope, scoped } from '../scope';
import { Header, Sessions } from './chat-sessions';
import { Bubble } from './chat-message';
import { codeHits, codebases, documents, mentionOptions, rank, rules, sites, tabTitle, type CodeRow, type Option } from './chat-mentions';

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
  const all = await got;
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

function Composer() {
  // Enter sends or starts a new line, by the setting (Settings › Agent); an Enter an input method takes does neither
  const ime = imeGuard();
  // ↑ with nothing typed brings back what was sent before in this conversation, the newest first; ↓ goes back toward
  // the newest and then to what was there (as Tobs' composer does)
  const recall = recallKeys((older) => back(older));
  const ed = draftEditor((key) => {
    if (ed.composing || ime.active) return;
    if (sends(key, sendKey()) || (key === 'Alt-Enter' && busy())) void submit(key === 'Alt-Enter');
    else ed.run(command('splitBlock'));
  }, recall);
  cleanup(() => {
    ime.dispose();
    ed.dispose();
  });
  // the words typed, and whether any were (chips alone can be sent: what they point at is the message)
  const words = signal(false);
  const skill = draftSkill;
  // an orchestrator takes the next message while it works: the server answers them in turn
  const busy = computed(() => !!chat() && working(chat()!) && !chat()?.orchestrator);
  // everything that goes along, each a chip in the text
  const drafts = computed<Draft[]>(() => [...draftQuotes().map((q) => ({ quote: q })), ...draftRefs().map((r) => ({ ref: r }))]);
  const look = (d: Draft) => lookOf(d, untracked(examples), untracked(timeline)?.notes ?? []);
  effect(() => {
    const ds = drafts();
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
    keepTyped(key(), now.words || now.chips.length ? ed.getJSON() : null);
    recallable();
  };
  // the words typed so far come back with the composer, and go with the conversation they were typed in
  const key = computed(typedKey);
  const put = (doc: RichNodeJSON | string) => {
    ed.setContent(doc);
    untracked(() => syncChips(ed, drafts(), look));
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
    active.set(s ? { sign: s.sign, query: s.st.query ?? '', from: s.st.range.from, to: s.st.range.to } : null);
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
  // the list follows the typing a moment later (a small debounce), with the best match highlighted
  const query = signal<{ sign: string; query: string } | null>(null);
  let wait: ReturnType<typeof setTimeout> | undefined;
  effect(() => {
    const a = active();
    clearTimeout(wait);
    if (!a) return query.set(null);
    const q = { sign: a.sign, query: a.query };
    const cur = untracked(query);
    // opening the list is at once; narrowing it waits for a pause
    if (!cur || cur.sign !== q.sign) query.set(q);
    else if (cur.query !== q.query) wait = setTimeout(() => query.set(q), 120);
  });
  // the codebases when the @ list opens, and the files matching each query as it narrows (the last answer asked wins)
  let open = false;
  let latest = '';
  effect(() => {
    const a = query();
    const at = !!a && a.sign === '@';
    if (at && !open) {
      const setCodebases = codebases.set;
      const setSites = sites.set;
      void op<Codebase[]>('list_codebases').then(setCodebases, () => setCodebases([]));
      void op<{ name: string; url: string; title: string }[]>('list_sites').then(setSites, () => setSites([]));
      const setDocuments = documents.set;
      void op<{ items: { name: string; title: string }[] }>('browse', { kind: ['document'] }).then(
        (r) => setDocuments(r.items),
        () => setDocuments([]),
      );
      const setRules = rules.set;
      void op<{ items: { name: string; detail: string }[] }>('browse', { kind: ['rule'] }).then(
        (r) => setRules(r.items),
        () => setRules([]),
      );
    }
    open = at;
    latest = at ? a!.query.trim() : '';
    if (!latest) return codeHits.set([]);
    const q = latest;
    const setHits = codeHits.set;
    void op<{ items: CodeRow[] }>('browse', { kind: ['code'], q }).then(
      (r) => latest === q && setHits(r.items.slice(0, 8)),
      () => setHits([]),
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
  const hi = signal(0);
  effect(() => {
    options();
    hi.set(0);
  });
  // the arrows are the list's while it shows, and bring back what was sent only when it does not
  effect(() => {
    options();
    sent();
    untracked(recallable);
  });
  let typedIn = '';
  effect(() => {
    const k = key();
    if (k === typedIn) return;
    typedIn = k;
    cursor = undefined;
    untracked(() => put(typedOf(k) ?? ''));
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
    active.set(null);
  };
  // the highlighted row stays in sight: the list scrolls as little as it must to show it
  const rows: ViewRef[] = [];
  const move = (by: number) => {
    hi.set((hi() + by + options().length) % options().length);
    rows[hi()]?.reveal({ vertical: 'nearest' });
  };
  // while the list is open, the arrows move the highlight and Enter or Tab takes it: the editor hands those keys to the
  // list (its suggestion's state counts them) only while there is a list to take them; Escape closes it there
  effect(() => {
    const open = options().length > 0;
    const a = active();
    if (!a) return;
    untracked(() => ed.run(setSuggestionOpen(open, a.sign === '@' ? 'at' : 'slash')));
  });
  // the desktops hand the keys to the app's keymap first; the web's editor keeps them and counts them instead
  effect(() => {
    if (!options().length) return;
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
  ed.on('revision', () => {
    const was = listed;
    const caret = ed.selection.head ?? -1;
    if (was && lines() === was.lines + 1 && caret === was.a.to + 2 && ed.textBetween(was.a.from, was.a.to) === `${was.a.sign}${was.a.query}`) {
      listed = null;
      ed.run({ command: 'chain', commands: [{ command: 'setTextSelection', pos: was.a.to, head: caret }, { command: 'deleteSelection' }] });
      active.set(was.a);
      return pick(was.o);
    }
    snap();
  });
  let counted = 0;
  ed.on('transaction', () => {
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
  const hasChips = () => !!(focusRef() || skill());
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
              onPress={() => void bring(importPicked())}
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
      <If when={options().length}>
        <Scroll class="max-h-96 rounded-(--radius-lg) bg-surface-container-high" contentClass="gap-(--space-1) p-(--space-2)" testID="suggestions">
          {options().map((o, i) => {
            // the guide's pointer picks an option the way a click does
            const at = spot(`option-${o.key}`, () => () => pick(o));
            return (
              <>
                {o.group !== options()[i - 1]?.group ? (
                  <Text class="px-(--space-4) pb-(--space-1) pt-(--space-2) text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">
                    {o.group}
                  </Text>
                ) : null}
                <Press
                  ref={(r: ViewRef) => {
                    rows[i] = r;
                    at?.(r);
                  }}
                  onPress={() => pick(o)}
                  selected={i === hi()}
                  class="flex-row items-center gap-(--space-3) rounded-(--radius-sm) px-(--space-3) py-(--space-2) hover:bg-accent selected:bg-secondary-container"
                  accessibilityLabel={`@${o.file ? `${o.file.name} ${o.file.time ?? ''} ${o.detail}` : o.label}`}
                  testID={`option-${o.key}`}
                >
                  {o.file ? (
                    <View class="w-16 items-center justify-center overflow-hidden rounded-(--radius-sm) bg-muted" style={{ aspectRatio: 16 / 9 }}>
                      {o.thumb ? (
                        <Image src={viewable(o.thumb)} class="h-full w-full object-cover" />
                      ) : (
                        <Icon name={o.icon} size={16} tone="muted-foreground" />
                      )}
                    </View>
                  ) : (
                    <View class="w-8 items-center">
                      <Icon name={o.icon} size={16} tone="muted-foreground" />
                    </View>
                  )}
                  <View class="flex-1 gap-(--space-1)">
                    {o.file ? (
                      <View class="flex-row items-center gap-(--space-2)">
                        <Chip label={o.file.time ? `${o.file.name} · ${o.file.time}` : o.file.name} icon={o.file.icon} tone={o.verdict ?? 'neutral'} />
                        {o.label ? (
                          <Text class="flex-1 truncate text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">{o.label}</Text>
                        ) : null}
                      </View>
                    ) : (
                      <Text class="truncate text-(length:--type-body-medium) leading-(--type-body-medium-line) font-medium text-foreground">{o.label}</Text>
                    )}
                    <Text class="truncate text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">{o.detail}</Text>
                  </View>
                </Press>
              </>
            );
          })}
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
        <View class={`flex-row flex-wrap gap-(--space-2) ${hasChips() ? 'px-(--space-2) pt-(--space-2)' : ''}`} testID="draft-chips">
          <If when={focusRef()}>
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
          </If>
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
            // a conversation not started yet says files can come in too (a drop anywhere, a paste, or +)
            placeholder={chat()?.messages.length ? tr('chat.placeholder') : tr('chat.placeholder_start')}
            accessibilityLabel={tr('chat.message_agent')}
            onChange={changed}
            onSelectionChange={follow}
            onCompositionChange={(e) => ime.change(e.composing)}
            onPasteFiles={(e) =>
              void bring(
                (async () => [
                  ...(await Promise.all(e.paste.files.map((f) => importBytes(f.name, f.data)))).flat(),
                  ...(e.paste.uris.length ? await importPaths(e.paste.uris) : []),
                ])(),
              )
            }
            class="max-h-60 min-h-10 px-(--space-2) pt-(--space-3) pb-(--space-1)"
            classes={{ content: 'text-(length:--type-body-medium) leading-(--type-body-medium-line) text-foreground', placeholder: 'text-muted-foreground' }}
            testID="composer"
          />
        </View>
        <View class="flex-row items-center gap-(--space-1)">
          {/* files come in here as they do dropped anywhere on the conversation or pasted: into the project's library,
              and along with the message as chips */}
          <IconButton icon="plus" label={tr('chat.add_files')} size="sm" onPress={() => void bring(importPicked())} testID="composer-add" />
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
const stills = scoped<Record<string, string>>({});
const asked = perScope(() => new Set<string>());
function stillOf(composition: string, t: number): string | undefined {
  const k = `${composition}@${t.toFixed(2)}`;
  if (!asked().has(k)) {
    asked().add(k);
    const update = stills.update;
    void op<{ file: string }[]>('still', { composition, t: [t] })
      .then(([f]) => f && update((all) => ({ ...all, [k]: f.file })))
      .catch(() => undefined);
  }
  return stills()[k];
}
const IMAGE = /\.(png|jpe?g|gif|webp|svg|avif)$/i;
/** What a draft looks like, when it is something to see: a mark's frame, an image, a video, a composition's frame. */
function previewOf(d: Draft): { image?: string; video?: string } | null {
  const comp = (name: string) => info()?.compositions.find((c) => c.name === name);
  if ('quote' in d) {
    const q = d.quote;
    if (q.kind === 'example') {
      const e = examples().find((x) => x.id === q.id);
      return e?.still ? { image: fileUrl(e.still) } : null;
    }
    if (q.kind === 'moment' || q.kind === 'note') {
      const t = q.kind === 'moment' ? q.t : timeline()?.notes.find((n) => n.id === q.id)?.t;
      const f = t !== undefined ? stillOf(q.composition, t) : undefined;
      return f ? { image: outUrl(f) } : null;
    }
    return null;
  }
  const r = d.ref;
  if (r.kind === 'example') {
    const e = examples().find((x) => x.id === r.id);
    return e?.still ? { image: fileUrl(e.still) } : null;
  }
  if (r.kind === 'media' && IMAGE.test(r.id)) return { image: fileUrl(r.id) };
  if (r.kind === 'reference') return { video: `${base()}/reference?path=${encodeURIComponent(r.id)}` };
  if (r.kind === 'composition' && comp(r.id)) {
    const f = stillOf(r.id, Math.min(2, (comp(r.id)?.duration ?? 4) / 2));
    return f ? { image: outUrl(f) } : null;
  }
  return null;
}
/** Over the words, the things one can see that go along (images, videos, frames of compositions), one row that
 * scrolls sideways when there are more than fit; the rest (an element, a skill, a file of code) is its chip alone. */
function Previews(props: { drafts: Draft[] }) {
  const seen = computed(() => props.drafts.map((d) => ({ d, p: previewOf(d) })).filter((x) => x.p));
  return (
    <If when={seen().length}>
      <Scroll horizontal class="px-(--space-1) pt-(--space-1)" contentClass="flex-row gap-(--space-2)" testID="draft-previews">
        {seen().map(({ d, p }) => (
          <View
            class="w-24 overflow-hidden rounded-(--radius) bg-surface-container-high"
            style={{ aspectRatio: 16 / 9 }}
            tooltip={lookOf(d, examples(), timeline()?.notes ?? []).label}
            testID="draft-preview"
          >
            {p!.video ? (
              <Video src={p!.video} muted paused class="absolute inset-0 h-full w-full" />
            ) : (
              <Image src={viewable(p!.image!)} class="absolute inset-0 h-full w-full object-cover" />
            )}
          </View>
        ))}
      </Scroll>
    </If>
  );
}

/** How near the end (pt) still counts as at the end: a reply that grows while you are there keeps it in sight. */
const AT_END = 48;
/** How tall the fade is where the list comes out from under the header (Tobs' message panel). */
const FADE = space('space-6');
/** How tall the fade is up from the pane's bottom edge, under the floating composer's lower part. */
const BOTTOM_FADE = space('space-10');

/** The mask of a list `h` tall, as Tobs' message panel's: a layer between the list and the composer floating over it,
 * fading the list out up from the pane's bottom edge (so the words still show past the composer's top and sides as
 * they scroll under it) and in under the header at the top. */
const fade = (h: number) =>
  `linear-gradient(to bottom, transparent 0px, black ${Math.min(FADE, h / 5)}px, black ${Math.max(0, h - BOTTOM_FADE)}px, transparent ${h}px)`;

/** What the list and the composer floating over its end share: how far up from the pane's bottom the composer reaches,
 * and whether you have scrolled away from the end (回到底部 shows, and takes you back with `toEnd`). */
type Pane = { overlay: Signal<number>; away: Signal<boolean>; toEnd: () => void };

/** The conversation, kept at its end while you are there: a reply streaming in scrolls along with it. Scroll up to
 * read back and it stays where you put it, with 回到底部 just above the composer to go back down (and follow again).
 * The list runs on under the composer, which floats over its end as Tobs' does: its last message stops above the
 * composer, and scrolled up the words pass behind it, fading out only toward the pane's bottom edge. */
function Messages(props: { pane: Pane }) {
  let box: ScrollRef | undefined;
  const y = signal(0);
  const view = signal(0);
  const content = signal(0);
  const follow = signal(true);
  const end = () => Math.max(0, content() - view());
  const toEnd = () => {
    follow.set(true);
    box?.scrollTo({ y: end(), animated: false });
  };
  props.pane.toEnd = toEnd;
  effect(() => props.pane.away.set(!follow() && end() - y() >= AT_END));
  cleanup(() => props.pane.away.set(false));
  // another conversation opens at its end
  effect(() => {
    if (chat()?.id) untracked(() => follow.set(true));
  });
  // while following, every change of size (a new message, a reply growing, the composer growing) goes to the end
  effect(() => {
    const to = end();
    if (untracked(follow) && view()) box?.scrollTo({ y: to, animated: false });
  });
  return (
    <Scroll
      class="flex-1"
      style={{ maskImage: fade(view()) }}
      testID="messages"
      ref={(r) => (box = r)}
      scrollEventThrottle={50}
      onScroll={bind((e) => {
        y.set(e.offset.y);
        follow.set(end() - e.offset.y < AT_END);
      })}
      onLayout={bind((e) => view.set(e.bounds.size.height))}
    >
      <View
        class="gap-(--space-5) px-(--space-5) pt-(--space-5)"
        style={{ paddingBottom: FADE + props.pane.overlay() }}
        onLayout={bind((e) => content.set(e.bounds.size.height))}
      >
        {(chat()?.messages ?? []).map((m) => (
          <Bubble m={m} />
        ))}
      </View>
    </Scroll>
  );
}

export function ChatPane() {
  const pane: Pane = { overlay: signal(0), away: signal(false), toEnd: () => {} };
  const emptyHeight = signal(0);
  return (
    <View
      class="flex-1"
      onFileDragEnter={() => over.set(true)}
      onFileDragLeave={() => over.set(false)}
      onFileDrop={(e) => {
        over.set(false);
        void bring(e.files.length ? importFiles(e.files) : importPaths(e.uris));
      }}
      testID="chat-pane"
    >
      <Header />
      <AssignmentBar />
      <If when={!sessionsOpen()} else={<Sessions />}>
        <View class="flex-1">
          <If
            when={chat()?.messages.length}
            else={
              <Scroll
                class="flex-1"
                style={{ maskImage: fade(emptyHeight()) }}
                contentClass="gap-(--space-5) px-(--space-5)"
                contentStyle={{ paddingBottom: FADE + pane.overlay() }}
                onLayout={bind((e) => emptyHeight.set(e.bounds.size.height))}
                testID="chat-empty"
              >
                <Empty icon="message-square" title={tr('chat.empty')} />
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
          <View class="absolute inset-x-0 bottom-0" onLayout={bind((e) => pane.overlay.set(e.bounds.size.height))}>
            <Composer />
          </View>
        </View>
      </If>
      <DropCover />
    </View>
  );
}
