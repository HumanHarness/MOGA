// The conversation: messages with what they quote and the tools the agent used, and a composer that takes quotes,
// @-mentions and /skills the way Tobs' composer does (the query after @ or / opens a list; picking one makes a chip).
import { batch, cleanup, computed, effect, Image, keymap, Scroll, signal, Text, untracked, Video, View, type ScrollRef, type Signal, type ViewRef } from 'nsh';
import { Button as Press, command, RichEditor, setSuggestionOpen, TextView, type RichNodeJSON } from 'nsh/base';
import { Button, IconButton } from '../ui/button';
import { spot } from '../ui/spot';
import { Chip } from '../ui/chip';
import { space } from '../ui/shape';
import { TextField } from '../ui/field';
import { Dot, Empty } from '../ui/surface';
import { Icon, type IconName } from '../ui/icon';
import { base, fileUrl, op, outUrl, type ChatSummary, type Codebase, type Example, type Message, type Question, type Quote, type Ref } from '../api';
import {
  chat,
  chats,
  composition,
  deleteChat,
  focusRef,
  info,
  renameChat,
  resolveAssignment,
  sessionsOpen,
  tabs,
  watchSessions,
  withTab,
  openComposition,
  playhead,
  playing,
  selection,
  draftQuotes,
  defaultEngine,
  draftRefs,
  draftSkill,
  prefill,
  asking,
  citing,
  paletteOpen,
  engines,
  examples,
  references,
  media,
  mention,
  newChat,
  openChat,
  quote,
  send,
  tell,
  skills,
  stop,
  timeline,
  restoreTo,
  versions,
  listedAsNote,
  sendKey,
  replySteps,
  keepTyped,
  typedKey,
  typedOf,
} from '../store';

// replies taken back with 回到这条之前: the version to return to if that is undone
const undo = scoped<Record<string, string>>({});
import { quoteLabel } from './describe';
import { aboutOf, Calls, iconOf, toolName, type Call } from './calls';
import { ApprovalPicker, TurnChanges } from './review';
import { ModelMenu } from './model-menu';
import { chipOf, chipsIn, clock, draftEditor, recallKeys, sends, wordsOf, keyOf, lookOf, REF_ICON, span, syncChips, type Draft } from './draft';
import { importBytes, importFiles, importPaths, importPicked, localDetail, refOfImport, type Imported } from './assets';
import { quoteSelection } from './feedback';
import { Starters } from './starters';
import { KeySetup } from './providers';
import { t as tr } from 'nsh/i18n';
import { bind, here, perScope, scoped } from '../scope';

const ENGINE_NAME: Record<string, string> = { claude: 'Claude Code', codex: 'Codex', deepseek: 'DeepSeek' };
/** Below this composer width the model shows its maker's mark alone (Tobs' ICON_ONLY). */
const MODEL_ICON_BELOW = 300;
/** A chat's name; a new one is named on the server in Chinese (or not at all), so it shows in the language of the Studio. */
const titleOf = (t?: string) => (!t || t === '新对话' ? tr('chat.new') : t);

/** Nothing can answer yet (the engines are known, and none is ready): the composer asks for a model service first. */
const needsModel = () => engines().length > 0 && !engines().some((e) => e.ok);

const fallbackEngine = () => defaultEngine() ?? chat()?.engine ?? engines().find((e) => e.ok)?.id ?? 'deepseek';

// Like Cursor's chat: one conversation at a time with a way back to all of them, and a new one a click away.
function Header() {
  const open = () => {
    sessionsOpen.set(true);
    watchSessions();
  };
  return (
    <View class="h-12 flex-row items-center gap-(--space-2) px-(--space-3)">
      <If when={sessionsOpen()} else={<IconButton icon="chevron-left" label={tr('chat.all')} onPress={open} testID="sessions" />}>
        <Text class="pl-(--space-3) text-(length:--type-body-medium) leading-(--type-body-medium-line) font-semibold text-foreground">{tr('chat.all')}</Text>
      </If>
      <View class="flex-1">
        <If when={!sessionsOpen()}>
          <Text class="truncate text-(length:--type-body-medium) leading-(--type-body-medium-line) font-medium text-foreground" testID="chat-title">
            {titleOf(chat()?.title)}
          </Text>
        </If>
      </View>
      <If when={orchestratorEngine()}>
        <IconButton icon="split" label={tr('chat.new_orchestrator')} onPress={() => newChat(orchestratorEngine()!, {}, true)} testID="new-orchestrator" />
      </If>
      <IconButton icon="square-pen" label={tr('chat.new')} onPress={() => newChat(fallbackEngine())} testID="new-chat" />
    </View>
  );
}

/** An orchestrator plans with DeepSeek or a model service: the one the composer is on when it is one, else the first ready. */
const orchestratorEngine = () => {
  const ok = (id?: string | null) => (id === 'deepseek' || id === 'api') && engines().some((e) => e.id === id && e.ok);
  return [fallbackEngine(), 'deepseek', 'api'].find(ok) as 'deepseek' | 'api' | undefined;
};
/** A chat's mode as a word: compose, edit, or (none) design. */
const modeLabel = (m?: string) =>
  tr(m === 'compose' || m === 'lite' ? 'chat.mode_compose' : m === 'edit' || m === 'cut' ? 'chat.mode_edit' : 'chat.mode_design');
const toneOf = (status: string) => (status === 'running' ? 'primary' : status === 'error' ? 'bad' : 'muted') as 'primary' | 'bad' | 'muted';

/** Above an assignment's conversation: the orchestrator it works for (a press goes back), its mode, and resolving it. */
function AssignmentBar() {
  const parent = () => chats().find((c) => c.id === chat()?.parent);
  return (
    <If when={chat()?.parent}>
      <View class="flex-row items-center gap-(--space-2) px-(--space-3) pb-(--space-2)" testID="assignment-bar">
        <Press
          onPress={() => openChat(chat()!.parent!)}
          accessibilityLabel={tr('chat.back_to', { title: titleOf(parent()?.title) })}
          class="flex-1 flex-row items-center gap-(--space-2) rounded-(--radius-sm) px-(--space-2) py-(--space-1) hover:bg-accent"
          testID="back-to-orchestrator"
        >
          <Icon name="split" size={16} tone="primary" />
          <Text class="truncate text-(length:--type-label-medium) leading-(--type-label-medium-line) font-medium text-primary">
            {tr('chat.back_to', { title: titleOf(parent()?.title) })}
          </Text>
        </Press>
        <Chip label={modeLabel(chat()?.mode)} size="sm" />
        <Button
          label={chat()?.resolved ? tr('chat.reopen') : tr('chat.resolve')}
          icon={chat()?.resolved ? 'rotate-ccw-clock' : 'check'}
          variant="text"
          size="sm"
          onPress={() => void resolveAssignment(chat()!, !!chat()?.resolved)}
          testID="resolve-assignment"
        />
      </View>
    </If>
  );
}

/** The assignments an orchestrator's reply started or sent on, as cards in the conversation: each says how it is
 * going and what it last said, and opens its own conversation, where the person may talk to it directly. */
function Assignments(props: { m: Message }) {
  const shown = computed(() => {
    const kids = chats().filter((c) => c.parent === chat()?.id);
    const ids = (props.m.tools ?? []).flatMap((t) => {
      const i = (t.input ?? {}) as { title?: string; chat?: string };
      if (t.ok === false) return [];
      if (t.name === 'send_to_assignment') return i.chat ? [i.chat] : [];
      if (t.name !== 'create_assignment') return [];
      // a new assignment is the orchestrator's conversation of that title made at this reply or after it
      const made = kids.filter((c) => c.title === i.title && c.createdAt >= props.m.at).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
      return made[0] ? [made[0].id] : [];
    });
    return [...new Set(ids)].map((id) => kids.find((c) => c.id === id)).filter((c): c is ChatSummary => !!c);
  });
  return (
    <If when={shown().length}>
      <View class="gap-(--space-2)" testID="assignments">
        {shown().map((a) => (
          <Press
            onPress={() => openChat(a.id)}
            accessibilityLabel={tr('chat.open', { title: titleOf(a.title) })}
            class="flex-row items-center gap-(--space-3) rounded-(--radius-lg) bg-surface-container px-(--space-4) py-(--space-3) hover:bg-surface-container-high"
            testID={`assignment-${a.id}`}
          >
            <Dot tone={a.resolved ? 'good' : toneOf(a.status)} />
            <View class="flex-1 gap-(--space-1)">
              <Text class="truncate text-(length:--type-body-medium) leading-(--type-body-medium-line) font-medium text-foreground">{titleOf(a.title)}</Text>
              <Text class="truncate text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">
                {a.status === 'running' ? tr('chat.answering') : a.resolved ? tr('chat.resolved') : a.preview || tr('chat.no_messages')}
              </Text>
            </View>
            <Chip label={modeLabel(a.mode)} size="sm" />
          </Press>
        ))}
      </View>
    </If>
  );
}

/** The reports of an orchestrator's assignments, as they reach it: a line with each one, to open. */
function Reports(props: { m: Message }) {
  return (
    <View class="flex-row flex-wrap items-center gap-(--space-2)" testID="reports">
      <Icon name="split" size={16} tone="muted-foreground" />
      <Text class="text-(length:--type-label-medium) leading-(--type-label-medium-line) text-muted-foreground">{tr('chat.reports')}</Text>
      {(props.m.reports ?? []).map((r, i) => (
        <Chip
          testID={`report-${i}`}
          label={r.title}
          icon={r.status === 'error' ? 'x' : 'check'}
          tone={r.status === 'error' ? 'bad' : 'good'}
          size="sm"
          onPress={() => void openChat(r.chat)}
        />
      ))}
    </View>
  );
}

const ago = (iso: string) => {
  const s = (Date.now() - Date.parse(iso)) / 1000;
  if (s < 60) return tr('time.just_now');
  if (s < 3600) return tr('time.minutes_ago', { n: Math.floor(s / 60) });
  if (s < 86400) return tr('time.hours_ago', { n: Math.floor(s / 3600) });
  return tr('time.days_ago', { n: Math.floor(s / 86400) });
};

/** Every conversation, newest first, searchable; the ones an agent is still answering say so. */
function Sessions() {
  const query = signal('');
  const renaming = signal<string | null>(null);
  const title = signal('');
  const shown = computed(() => {
    const q = query().trim().toLowerCase();
    const hit = chats().filter((c) => !q || c.title.toLowerCase().includes(q) || c.preview.toLowerCase().includes(q));
    // an orchestrator's assignments sit under it, the open ones first
    const kids = (id: string) => hit.filter((c) => c.parent === id).sort((a, b) => Number(!!a.resolved) - Number(!!b.resolved));
    return hit.filter((c) => !c.parent || !hit.some((p) => p.id === c.parent)).flatMap((c) => [c, ...kids(c.id)]);
  });
  return (
    <View class="flex-1 gap-(--space-3) px-(--space-4) pb-(--space-4)">
      <TextField value={query()} onChange={query.set} label={tr('chat.search')} placeholder={tr('chat.search')} icon="search" testID="session-search" />
      <Scroll class="flex-1" contentClass="gap-(--space-2)" testID="session-list">
        <If when={shown().length} else={<Empty icon="message-square" title={tr('chat.none')} body={tr('chat.none_body')} />}>
          {shown().map((c) => (
            <View
              class={`flex-row items-center gap-(--space-2) rounded-(--radius-lg) pr-(--space-2) ${c.parent ? 'ml-(--space-6)' : ''} ${c.id === chat()?.id ? 'bg-secondary-container' : 'hover:bg-surface-container'}`}
              testID={`session-${c.id}`}
            >
              <Press
                onPress={() => openChat(c.id)}
                class="flex-1 flex-row items-start gap-(--space-4) py-(--space-3) pl-(--space-4)"
                accessibilityLabel={tr('chat.open', { title: titleOf(c.title) })}
              >
                <View class="pt-(--space-2)">
                  <Dot tone={c.status === 'running' ? 'primary' : c.status === 'error' ? 'bad' : 'muted'} />
                </View>
                <View class="flex-1 gap-(--space-1)">
                  <If
                    when={renaming() === c.id}
                    else={
                      <Text class="truncate text-(length:--type-body-medium) leading-(--type-body-medium-line) font-medium text-foreground">
                        {titleOf(c.title)}
                      </Text>
                    }
                  >
                    <TextField
                      value={title()}
                      onChange={title.set}
                      autoFocus
                      onSubmit={async () => {
                        await renameChat(c.id, title());
                        renaming.set(null);
                      }}
                      label={tr('chat.name')}
                      testID="session-title"
                    />
                  </If>
                  <Text class="truncate text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">
                    {c.status === 'running' ? tr('chat.answering') : c.preview || tr('chat.no_messages')}
                  </Text>
                  <Text class="tabular-nums text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">{`${c.orchestrator ? tr('chat.orchestrator') : c.parent ? modeLabel(c.mode) + (c.resolved ? ' · ' + tr('chat.resolved') : '') : (ENGINE_NAME[c.engine] ?? c.engine)} · ${tr('chat.count', { n: c.count })} · ${ago(c.last)}`}</Text>
                </View>
              </Press>
              <IconButton
                icon="type"
                label={tr('chat.rename', { title: titleOf(c.title) })}
                size="sm"
                onPress={() => {
                  title.set(c.title);
                  renaming.set(c.id);
                }}
              />
              <IconButton icon="trash" label={tr('chat.delete', { title: titleOf(c.title) })} size="sm" onPress={() => deleteChat(c.id)} />
            </View>
          ))}
        </If>
      </Scroll>
    </View>
  );
}

/** Shows a quoted moment again: its composition at its time, with the region that was circled. */
function revisit(q: Quote) {
  if (q.kind !== 'moment') return;
  if (q.composition !== composition()) openComposition(q.composition);
  playing.set(false);
  playhead.set(q.t);
  selection.set({ scope: 'frame', t: q.t, region: q.region, layers: q.layers, label: quoteLabel(q, examples(), timeline()?.notes) });
}

function QuoteCard(props: { q: Quote; mine: boolean }) {
  const all = chat()?.messages ?? [];
  const q = props.q;
  const text = q.kind === 'message' ? (q.excerpt ?? all.find((m) => m.id === q.message)?.text ?? '') : quoteLabel(q, examples(), timeline()?.notes);
  const e = q.kind === 'example' ? examples().find((x) => x.id === q.id) : undefined;
  const card = (
    <View
      class={`flex-row items-center gap-(--space-3) rounded-(--radius-sm) px-(--space-3) py-(--space-2) ${props.mine ? 'bg-surface-container-lowest/50' : 'bg-surface-container-high'}`}
    >
      <Icon
        name={q.kind === 'moment' ? 'scan' : q.kind === 'example' ? (e?.verdict === 'good' ? 'thumbs-up' : 'thumbs-down') : 'quote'}
        size={16}
        tone="muted-foreground"
      />
      <Text class="line-clamp-2 flex-1 text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">{text}</Text>
    </View>
  );
  return q.kind === 'moment' ? (
    <Press onPress={() => revisit(q)} accessibilityLabel={tr('chat.revisit', { text })} class="rounded-(--radius-sm) active:opacity-80" testID="quote-moment">
      {card}
    </Press>
  ) : (
    card
  );
}

// a reply's Markdown at the conversation's size: body text, small headings, compact lists and code
// a reply's words, its thoughts and what it said along the way: one type role, body-medium
const ANSWER = 'text-(length:--type-body-medium) leading-(--type-body-medium-line) tracking-(--type-body-medium-tracking)';
const MD = {
  paragraph: ANSWER,
  heading: `mt-(--space-3) ${ANSWER} font-semibold`,
  list: 'gap-(--space-1)',
  code: 'rounded-(--radius-sm) bg-surface-container-high px-(--space-2) text-(length:--type-body-small) leading-(--type-body-small-line)',
  codeBlock: 'rounded-(--radius) text-(length:--type-body-small) leading-(--type-body-small-line)',
};
type Step = { kind: 'text'; text: string } | { kind: 'thinking'; text: string } | { kind: 'tools'; calls: Call[] };
/** A reply in the order it happened: its text cut where each thought and tool call came, calls that came together
 * kept together, one row each (a reply saved before calls knew their place lists them after the text). */
export function stepsOf(text: string, tools: NonNullable<Message['tools']>, thinking: NonNullable<Message['thinking']> = []): Step[] {
  // a thought comes before the tool calls that followed it; ties keep the order they came in
  const marks = [
    ...thinking.map((x) => ({ at: x.at, order: x.tools - 0.5, thought: x.text })),
    ...tools.map((c, k) => ({ at: c.at ?? text.length, order: k, call: c })),
  ].sort((x, y) => x.order - y.order);
  const steps: Step[] = [];
  let from = 0;
  for (const mark of marks) {
    const at = Math.min(Math.max(mark.at, from), text.length);
    const said = text.slice(from, at).trim();
    if (said) steps.push({ kind: 'text', text: said });
    from = at;
    const last = steps[steps.length - 1];
    if ('thought' in mark) {
      if (mark.thought.trim()) steps.push({ kind: 'thinking', text: mark.thought.trim() });
    } else if (last?.kind === 'tools') last.calls.push(mark.call);
    else steps.push({ kind: 'tools', calls: [mark.call] });
  }
  const rest = text.slice(from).trim();
  if (rest) steps.push({ kind: 'text', text: rest });
  return steps;
}

/** What the model thought, set like the answer in a quieter ink: a few lines, all of it on a press. */
function Thought(props: { text: string; running: boolean }) {
  const open = signal(false);
  return (
    <Press
      onPress={() => open.set(!open())}
      accessibilityLabel={open() ? tr('chat.thought_less') : tr('chat.thought_more')}
      class="rounded-(--radius-sm) active:opacity-80"
      testID="thinking"
    >
      <If when={open()} else={<Text class={`line-clamp-3 ${ANSWER} text-muted-foreground`}>{props.text.replace(/\s+/g, ' ')}</Text>}>
        <TextView markdown={props.text} options={{ streaming: props.running }} class={`${ANSWER} text-muted-foreground`} classes={MD} />
      </If>
    </Press>
  );
}

const count = (n: number) => (n >= 10000 ? `${Math.round(n / 1000)}k` : n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n));
/** Under a finished reply: tokens in and out, how fast it wrote and how long it took (what the engine reported). */
export function statsOf(u: NonNullable<Message['usage']>) {
  const parts: string[] = [];
  if (u.input) parts.push(tr('chat.tokens_in', { n: count(u.input) }));
  if (u.output) parts.push(tr('chat.tokens_out', { n: count(u.output) }));
  if (u.output && u.ms) parts.push(tr('chat.tps', { n: (u.output / (u.ms / 1000)).toFixed(1) }));
  if (u.ms) parts.push(tr('chat.took', { n: (u.ms / 1000).toFixed(1) }));
  return parts.join(' · ');
}

/** What a reply did along the way, in order: each thought, its tool calls (a row each, or grouped, as Settings says),
 * and what it said between them, all in the answer's type. */
function StepList(props: { m: Message; steps: Step[]; running: boolean }) {
  return (
    <View class="gap-(--space-3)" testID="reply-steps">
      {props.steps.map((step) =>
        step.kind === 'tools' ? (
          <Calls calls={step.calls} m={props.m} grouped={replySteps() === 'groups'} />
        ) : step.kind === 'thinking' ? (
          <Thought text={step.text} running={props.running} />
        ) : (
          <TextView markdown={step.text} options={{ streaming: props.running }} class={`${ANSWER} text-foreground`} classes={MD} />
        ),
      )}
    </View>
  );
}

/** The step a running reply is on, as one short line: the tool it is calling and on what, or that it is thinking. */
function nowDoing(steps: Step[]): string {
  const last = [...steps].reverse().find((s) => s.kind !== 'text');
  if (!last) return tr('chat.answering');
  if (last.kind === 'thinking') return tr('chat.thought');
  const c = last.calls[last.calls.length - 1]!;
  return [toolName(c.name), aboutOf(c)].filter(Boolean).join(' · ');
}

/** How long a reply took and how many tools it called, for the line over its work. */
function workSummary(m: Message, steps: Step[]): string {
  const calls = steps.reduce((n, s) => n + (s.kind === 'tools' ? s.calls.length : 0), 0);
  return [calls ? tr('chat.work_tools', { n: calls }) : '', m.usage?.ms ? tr('chat.took', { n: (m.usage.ms / 1000).toFixed(1) }) : '']
    .filter(Boolean)
    .join(' · ');
}

/** The work of a reply above its answer: a line that says the step it is on (or, once done, what it took), then the
 * thoughts and calls in order; the line folds them away. */
function Work(props: { m: Message; steps: Step[] }) {
  const folded = signal(false);
  const running = () => props.m.status === 'running';
  return (
    <View class="gap-(--space-2)" testID="reply-work">
      <Press
        onPress={() => folded.set(!folded())}
        accessibilityLabel={folded() ? tr('chat.work_more') : tr('chat.work_less')}
        class="flex-row items-center gap-(--space-2) self-start rounded-(--radius-sm) py-(--space-1) pr-(--space-3) hover:bg-surface-container"
        testID="reply-work-toggle"
      >
        <View class="w-(--space-5) items-center justify-center">
          {running() ? <Dot tone="primary" /> : <Icon name="circle-check" size={14} tone="muted-foreground" />}
        </View>
        <Text class="truncate text-(length:--type-label-medium) leading-(--type-label-medium-line) tracking-(--type-label-medium-tracking) font-medium text-muted-foreground">
          {running() ? nowDoing(props.steps) : [tr('chat.work_done'), workSummary(props.m, props.steps)].filter(Boolean).join(' · ')}
        </Text>
        <Icon name={folded() ? 'chevron-right' : 'chevron-down'} size={16} tone="muted-foreground" />
      </Press>
      <If when={!folded()}>
        <StepList m={props.m} steps={props.steps} running={running()} />
      </If>
    </View>
  );
}

/** A reply cut into its work and its answer: the work keeps what was said along the way and leaves out only the
 * answer at the end (none while it runs). */
function partsOf(m: Message) {
  const steps = stepsOf(m.text, m.tools ?? [], m.thinking);
  const texts = steps.filter((s) => s.kind === 'text');
  if (!steps.some((s) => s.kind !== 'text')) return { work: [] as Step[], answer: texts };
  const last = steps[steps.length - 1];
  const answer: Step[] = m.status !== 'running' && last?.kind === 'text' ? [last] : [];
  // the call a running reply is on shows that it runs
  const work = steps.filter((s) => !answer.includes(s));
  const lastWork = work[work.length - 1];
  if (m.status === 'running' && lastWork?.kind === 'tools') {
    const calls = lastWork.calls;
    calls[calls.length - 1] = { ...calls[calls.length - 1]!, running: true };
  }
  return { work, answer };
}

/** A reply on the page's ground at the panel's full width: its work, then the answer. */
function Reply(props: { m: Message }) {
  const m = props.m;
  return (
    <View class="gap-(--space-4)">
      {partsOf(m).work.length ? <Work m={m} steps={partsOf(m).work} /> : null}
      <If when={m.status === 'running' && !m.text && !m.tools?.length && !m.thinking?.length}>
        <Text class={`${ANSWER} text-muted-foreground`}>{tr('chat.thinking')}</Text>
      </If>
      {partsOf(m).answer.map((step, k, all) => (
        <TextView
          markdown={step.kind === 'text' ? step.text : ''}
          options={{ streaming: m.status === 'running' && k === all.length - 1 }}
          class={`${ANSWER} text-foreground`}
          classes={MD}
        />
      ))}
    </View>
  );
}

/** What the agent asks the person before it goes on (a request of one sentence leaves the film's length or look open):
 * each question with its options as chips to tap (one, or several where it says so) and a field for their own words;
 * 发送 hands the answers back and the turn goes on, 跳过 leaves them to the agent. Once answered, what was said. */
function Questions(props: { a: NonNullable<Message['asks']>[number]; questions: Question[]; running: boolean }) {
  const a = props.a;
  const qs = props.questions;
  // per question: the labels picked, and what the person wrote instead of (or besides) them
  const picked = signal<Record<string, string[]>>({});
  const own = signal<Record<string, string>>({});
  const sent = signal(false);
  const open = () => a.allow === undefined && props.running && !sent();
  const pick = (q: Question, label: string) => {
    const now = picked()[q.question] ?? [];
    const next = q.multiSelect ? (now.includes(label) ? now.filter((x) => x !== label) : [...now, label]) : now.includes(label) ? [] : [label];
    picked.set({ ...picked(), [q.question]: next });
  };
  const on = (q: Question, label: string) => (picked()[q.question] ?? []).includes(label);
  const answerOf = (q: Question) => [...(picked()[q.question] ?? []), ...[(own()[q.question] ?? '').trim()].filter(Boolean)].join(', ');
  const ready = () => qs.every((q) => answerOf(q));
  const send = async (skip = false) => {
    const c = chat();
    if (!c) return;
    const w = here();
    sent.set(true);
    const answers = skip ? undefined : Object.fromEntries(qs.map((q) => [q.question, answerOf(q)]).filter(([, v]) => v));
    await op('answer_agent', { chat: c.id, ask: a.id, allow: !skip, ...(answers ? { answers } : {}) }).catch((e: Error) =>
      w.run(() => {
        sent.set(false);
        tell(e.message);
      }),
    );
  };
  return (
    <View class={`gap-(--space-3) rounded-(--radius) ${open() ? 'bg-secondary-container px-(--space-4) py-(--space-3)' : ''}`} testID={`ask-${a.id}`}>
      <View class="flex-row items-center gap-(--space-2)">
        <Icon name="message-circle-question-mark" size={16} tone={open() ? 'on-secondary-container' : 'muted-foreground'} />
        <Text class={`${ANSWER} font-medium ${open() ? 'text-on-secondary-container' : 'text-foreground'}`}>
          {open() ? tr('chat.questions') : a.answers ? tr('chat.answered') : tr('chat.skipped')}
        </Text>
      </View>
      {qs.map((q, n) => (
        <View class="gap-(--space-2)" testID={`question-${n}`}>
          <View class="flex-row flex-wrap items-center gap-(--space-2)">
            {q.header ? <Chip label={q.header} size="sm" tone={open() ? 'raised' : 'neutral'} /> : null}
            <Text class={`${ANSWER} min-w-0 flex-1 ${open() ? 'text-on-secondary-container' : 'text-foreground'}`}>{q.question}</Text>
          </View>
          <If
            when={open()}
            else={
              <Text class={`${ANSWER} ${a.answers?.[q.question] ? 'text-foreground' : 'text-muted-foreground'}`} testID="question-answer">
                {a.answers?.[q.question] ?? tr('chat.left_to_agent')}
              </Text>
            }
          >
            {/* each option a row to tap: what it is, then what choosing it means; a check (or a dot) once picked */}
            <View class="gap-(--space-1)">
              {q.options.map((o, k) => (
                <Press
                  onPress={() => pick(q, o.label)}
                  accessibilityLabel={o.label}
                  class={`flex-row items-start gap-(--space-3) rounded-(--radius-sm) px-(--space-3) py-(--space-2) ${
                    on(q, o.label) ? 'bg-primary-container' : 'bg-surface-container-high hover:bg-surface-container-highest'
                  }`}
                  testID={`option-${n}-${k}`}
                >
                  <View class="pt-(--space-1)">
                    <Icon
                      name={on(q, o.label) ? (q.multiSelect ? 'square-check' : 'circle-check') : q.multiSelect ? 'square' : 'circle'}
                      size={16}
                      tone={on(q, o.label) ? 'on-primary-container' : 'muted-foreground'}
                    />
                  </View>
                  <View class="min-w-0 flex-1 gap-(--space-1)">
                    <Text class={`${ANSWER} font-medium ${on(q, o.label) ? 'text-on-primary-container' : 'text-foreground'}`}>{o.label}</Text>
                    {o.description ? (
                      <Text
                        class={`text-(length:--type-body-small) leading-(--type-body-small-line) ${on(q, o.label) ? 'text-on-primary-container' : 'text-muted-foreground'}`}
                      >
                        {o.description}
                      </Text>
                    ) : null}
                  </View>
                </Press>
              ))}
            </View>
            <TextField
              value={own()[q.question] ?? ''}
              onChange={(v) => own.set({ ...own(), [q.question]: v })}
              onSubmit={() => ready() && void send()}
              label={tr('chat.own_answer')}
              placeholder={tr('chat.own_answer')}
              testID={`own-${n}`}
            />
          </If>
        </View>
      ))}
      <If when={open()}>
        <View class="flex-row gap-(--space-2)">
          <Button label={tr('chat.send_answers')} icon="send" size="sm" disabled={!ready()} onPress={() => void send()} testID="ask-send" />
          <Button label={tr('chat.skip_questions')} variant="text" size="sm" onPress={() => void send(true)} testID="ask-skip" />
        </View>
      </If>
    </View>
  );
}

/** What the agent asked before going on (a command, an edit your settings do not allow by themselves): 允许 or 不行
 * while it waits, then what was answered. */
function Asked(props: { a: NonNullable<Message['asks']>[number]; running: boolean }) {
  const a = props.a;
  if (a.questions) return <Questions a={a} questions={a.questions} running={props.running} />;
  const answer = async (allow: boolean) => {
    const c = chat();
    if (!c) return;
    const w = here();
    await op('answer_agent', { chat: c.id, ask: a.id, allow }).catch((e: Error) => w.run(() => tell(e.message)));
  };
  const open = a.allow === undefined && props.running;
  // set like a tool call's row (features/calls.tsx): the tool's icon and name, then what it asks; while it waits, on a
  // tonal card with the two answers
  return (
    <View class={`gap-(--space-2) rounded-(--radius) ${open ? 'bg-secondary-container px-(--space-2) py-(--space-3)' : ''}`} testID={`ask-${a.id}`}>
      <View class={`flex-row items-center gap-(--space-3) ${open ? 'px-(--space-2)' : ''}`}>
        <View class="w-(--space-5) items-center justify-center">
          <Icon name={iconOf(a.tool)} size={16} tone={open ? 'on-secondary-container' : 'muted-foreground'} />
        </View>
        <Text class={`${ANSWER} shrink-0 font-medium ${open ? 'text-on-secondary-container' : 'text-foreground'}`}>{toolName(a.tool)}</Text>
        <Text class={`${ANSWER} min-w-0 flex-1 truncate ${open ? 'text-on-secondary-container' : a.allow ? 'text-muted-foreground' : 'text-destructive'}`}>
          {open ? tr('chat.ask') : a.allow ? tr('chat.allowed') : tr('chat.denied')}
        </Text>
      </View>
      <Text
        class={`${open ? 'ml-(--space-9)' : 'ml-(--space-8)'} font-mono text-(length:--type-body-small) leading-(--type-body-small-line) text-foreground`}
        testID="ask-title"
      >
        {a.title ?? a.tool}
      </Text>
      <If when={open}>
        <View class="ml-(--space-9) flex-row gap-(--space-2)">
          <Button label={tr('chat.allow')} icon="check" size="sm" onPress={() => void answer(true)} testID="ask-allow" />
          <Button label={tr('chat.deny')} icon="x" variant="text" size="sm" onPress={() => void answer(false)} testID="ask-deny" />
        </View>
      </If>
    </View>
  );
}

function Bubble(props: { m: Message }) {
  const m = props.m;
  if (m.from === 'report') return <Reports m={m} />;
  const mine = m.role === 'user';
  return (
    // only what the person said is a bubble; a reply is Markdown on the panel's ground at its full width
    <View class={`gap-(--space-2) ${mine ? 'items-end pl-(--space-9)' : 'items-stretch'}`} testID={`message-${m.role}`}>
      <View class={mine ? 'max-w-full gap-(--space-3) rounded-(--radius-lg) bg-primary-container px-(--space-4) py-(--space-3)' : 'gap-(--space-3)'}>
        {(m.quotes ?? []).map((q) => (
          <QuoteCard q={q} mine={mine} />
        ))}
        <If when={m.skill || m.refs?.length}>
          <View class="flex-row flex-wrap gap-(--space-2)">
            {m.skill ? <Chip label={`/${m.skill}`} icon="slash" tone="primary" /> : null}
            {(m.refs ?? []).map((r) => (
              <Chip
                label={r.focus ? tr('chat.looking_at', { name: tabTitle(r.kind, r.id) }) : (r.label ?? r.id)}
                icon={r.focus ? 'app-window' : REF_ICON[r.kind]}
              />
            ))}
          </View>
        </If>
        <If when={mine && m.text}>
          <Text class="text-(length:--type-body-medium) leading-(--type-body-medium-line) text-on-primary-container">{m.text}</Text>
        </If>
        {/* the reply: its work folded (a card, or a line), then the answer in full */}
        {mine ? null : <Reply m={m} />}
        {!mine && chat()?.orchestrator ? <Assignments m={m} /> : null}
        <If when={m.error}>
          <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-destructive">{m.ref ? `${m.error} (${m.ref})` : m.error}</Text>
        </If>
        {(m.asks ?? []).map((a) => (
          <Asked a={a} running={m.status === 'running'} />
        ))}
        {/* whether the reply is still coming, and once it is done what it took */}
        <If when={!mine && m.status === 'running'}>
          <View class="flex-row items-center gap-(--space-2)" testID="reply-streaming">
            <Dot tone="primary" />
            <Text class="text-(length:--type-label-small) leading-(--type-label-small-line) text-muted-foreground">{tr('chat.answering')}</Text>
          </View>
        </If>
        <If when={!mine && m.status === 'done' && m.usage && statsOf(m.usage)}>
          <Text class="tabular-nums text-(length:--type-label-small) leading-(--type-label-small-line) text-muted-foreground" testID="reply-stats">
            {statsOf(m.usage ?? {})}
          </Text>
        </If>
      </View>
      <View class="flex-row items-center gap-(--space-2) px-(--space-2)">
        <Text class="text-(length:--type-label-small) leading-(--type-label-small-line) text-muted-foreground">
          {mine
            ? m.from === 'orchestrator'
              ? tr('chat.orchestrator')
              : tr('chat.me')
            : `${ENGINE_NAME[m.engine ?? ''] ?? 'Agent'}${m.model ? ' · ' + m.model : ''}`}
        </Text>
        <Press
          onPress={() => quote({ kind: 'message', message: m.id, excerpt: m.text.slice(0, 120) })}
          accessibilityLabel={tr('chat.quote_message')}
          class="rounded-(--radius-sm) px-(--space-2) py-(--space-1) hover:bg-accent"
        >
          <Text class="text-(length:--type-label-small) leading-(--type-label-small-line) font-medium text-primary">{tr('chat.quote')}</Text>
        </Press>
        <If when={!mine && m.checkpoint && m.status !== 'running' && (undo()[m.id] || versions().some((c) => c.author.by?.message === m.id))}>
          <Press
            onPress={async () => {
              const w = here();
              const back = undo()[m.id];
              if (back) {
                await restoreTo(back, false, tr('chat.undo_revert'));
                w.run(() => {
                  const { [m.id]: _, ...rest } = undo();
                  undo.set(rest);
                });
              } else {
                const now = versions()[0]?.id;
                await restoreTo(m.checkpoint!, false, tr('chat.revert_message', { text: `${m.text.slice(0, 24)}${m.text.length > 24 ? '…' : ''}` }));
                if (now) w.run(() => undo.set({ ...undo(), [m.id]: now }));
              }
            }}
            accessibilityLabel={undo()[m.id] ? tr('chat.undo_revert_long') : tr('chat.revert_long')}
            class="flex-row items-center gap-(--space-1) rounded-(--radius-sm) px-(--space-2) py-(--space-1) hover:bg-accent"
            testID={`before-${m.id}`}
          >
            <Icon name="undo-2" size={16} tone="primary" />
            <Text class="text-(length:--type-label-small) leading-(--type-label-small-line) font-medium text-primary">
              {undo()[m.id] ? tr('chat.undo_revert') : tr('chat.revert')}
            </Text>
          </Press>
        </If>
      </View>
      {/* each element the reply changed, to keep or take back on its own (features/review.tsx) */}
      <If when={!mine && m.checkpoint && m.status !== 'running'}>
        <TurnChanges m={m} />
      </If>
    </View>
  );
}

// What @ can point at, in the order a person reaches for it: the tabs they have open, the feedback already given
// (comments, good and bad examples), every asset in the project, then the parts of what is on screen and templates.
type Option = {
  key: string;
  label: string;
  detail: string;
  group: string;
  icon: IconName;
  ref?: Ref;
  skill?: string;
  search?: string;
  /** Feedback rows: the file it is about and when, as one chip (teaser · 0:06–0:10), and the frame saved with it. */
  file?: { name: string; icon: IconName; time?: string };
  verdict?: 'good' | 'bad';
  thumb?: string;
  /** Something to do instead of a reference: the whole frame at the playhead goes in as a moment. */
  run?: () => void;
};
// the product's source: its codebases, and the files in them that match what is typed after @ (asked of the server,
// which searches every file; the look comes first: tokens, components, styles)
const codebases = scoped<Codebase[]>([]);
/** Websites kept for their look (list_sites). */
const sites = scoped<{ name: string; url: string; title: string }[]>([]);
/** The project's lint rules (taste rules), as browse lists them: @ one to talk about it. */
const rules = scoped<{ name: string; detail: string }[]>([]);
/** A file or folder of a codebase, as browse lists it for @. */
type CodeRow = { name: string; title: string; detail: string; isFolder?: boolean };
const codeHits = scoped<CodeRow[]>([]);
function codeOptions(query: string): Option[] {
  const words = query
    .toLowerCase()
    .split(/[\s+]+/)
    .filter(Boolean);
  const out: Option[] = codebases()
    .filter((c) => words.every((w) => `${c.name} 代码库 codebase`.toLowerCase().includes(w)))
    .map((c) => ({
      key: 'codebase:' + c.name,
      label: c.name,
      detail: tr('chat.codebase_detail', { n: c.files }),
      group: tr('chat.g.code'),
      icon: 'folder-code' as const,
      search: c.path,
      ref: { kind: 'codebase' as const, id: c.name, label: c.name },
    }));
  for (const w of sites())
    if (words.every((x) => `${w.name} ${w.title} ${w.url} 网站 官网 site`.toLowerCase().includes(x)))
      out.push({
        key: 'site:' + w.name,
        label: w.name,
        detail: tr('chat.site_detail', { title: w.title || w.url }),
        group: tr('chat.g.assets'),
        icon: 'globe',
        search: w.url,
        ref: { kind: 'site', id: w.name, label: w.name },
      });
  for (const r of rules())
    if (words.every((x) => `${r.name} ${r.detail} 规则 lint rule`.toLowerCase().includes(x)))
      out.push({
        key: 'rule:' + r.name,
        label: r.name,
        detail: localDetail(r.detail),
        group: tr('chat.g.rules'),
        icon: 'ruler',
        search: r.detail,
        ref: { kind: 'rule', id: r.name, label: r.name },
      });
  for (const f of codeHits()) {
    const at = f.name.slice(0, f.name.lastIndexOf('/'));
    out.push({
      key: 'code:' + f.name,
      label: f.title,
      detail: `${f.detail} · ${at}`,
      group: tr('chat.g.code'),
      icon: f.isFolder ? 'folder-code' : 'file-code',
      search: f.name,
      ref: { kind: 'code', id: f.name, label: f.title },
    });
  }
  return out;
}

/** The file a mark is about: a reference's file name, an asset, or a composition. */
function fileOf(e: Example): { name: string; icon: IconName; time?: string } {
  const time = span(e.from ?? e.t, e.to);
  if (e.reference) return { name: e.reference.split('/').pop() ?? e.reference, icon: 'video', time };
  if (e.asset && !e.composition) return { name: e.asset, icon: 'shapes', time };
  return { name: e.composition ?? e.asset ?? e.id, icon: 'clapperboard', time };
}
/** Where a piece of feedback sits, as a path: project › scene › element (the file and its time are in the chip). */
const whereOf = (scene?: string, element?: string) => [info()?.name, scene, element].filter(Boolean).join(' › ');
const tabTitle = (kind: string, name: string) => (kind === 'composition' ? (info()?.compositions.find((c) => c.name === name)?.title ?? name) : name);
function mentionOptions(query: string): Option[] {
  const tl = timeline();
  const out: Option[] = [];
  // what is on screen at the playhead comes first: the whole frame, its scene, the elements in it
  if (tl && composition()) {
    const t = playhead();
    const sc = tl.scenes.find((s) => t >= s.start && t < s.end) ?? tl.scenes.at(-1);
    out.push({
      key: 'now:frame',
      label: tr('chat.whole_frame'),
      detail: `${tl.composition} · ${t.toFixed(2)} s`,
      group: tr('chat.g.now'),
      icon: 'scan',
      search: '画面 frame 当前 现在',
      run: () => quoteSelection(null),
    });
    if (sc)
      out.push({
        key: 'now:scene:' + sc.id,
        label: sc.id,
        detail: tr('chat.scene_detail', { span: `${sc.start.toFixed(1)}–${sc.end.toFixed(1)} s` }),
        group: tr('chat.g.now'),
        icon: 'film',
        search: '合成 composition',
        ref: { kind: 'scene', id: sc.id, label: sc.id },
      });
    for (const track of tl.tracks)
      for (const p of track.parts.filter((x) => t >= x.start && t < x.end))
        out.push({
          key: `now:layer:${p.scene}/${p.layer}`,
          label: p.layer,
          detail: tr('chat.layer_now', { scene: p.scene }),
          group: tr('chat.g.now'),
          icon: 'component',
          search: '组件 element layer',
          ref: { kind: 'layer', id: p.layer, scene: p.scene, label: p.layer },
        });
  }
  for (const t of tabs()) {
    if (t.kind === 'compare') continue;
    if (t.kind === 'doc') {
      // an open rule or code file is offered as itself; a skill is reached with /
      const [kind, ...rest] = t.name.split(':');
      const id = rest.join(':');
      if (kind === 'rule' || kind === 'code')
        out.push({
          key: `tab:doc:${t.name}`,
          label: id,
          detail: tabTitle(t.kind, t.name),
          group: tr('chat.g.tabs'),
          icon: kind === 'rule' ? 'ruler' : 'file-code',
          ref: { kind, id, label: id },
        });
      continue;
    }
    out.push({
      key: `tab:${t.kind}:${t.name}`,
      label: tabTitle(t.kind, t.name),
      detail: t.kind === 'composition' ? tr('chat.composition') : tr('chat.asset'),
      group: tr('chat.g.tabs'),
      icon: t.kind === 'composition' ? 'clapperboard' : 'shapes',
      ref: { kind: t.kind, id: t.name, label: tabTitle(t.kind, t.name) },
    });
  }
  for (const n of (tl?.notes ?? []).filter((x) => x.status === 'open' && listedAsNote(x)))
    out.push({
      key: 'note:' + n.id,
      label: whereOf(n.scene, n.layers?.length ? n.layers.join(' ') : (n.layer ?? n.track)),
      detail: n.text,
      file: { name: tl?.composition ?? '', icon: 'clapperboard', time: span(n.t, n.to) },
      search: `${tl?.composition ?? ''}@${+n.t.toFixed(2)}s ${n.layer ?? ''} 批注`,
      group: tr('chat.g.feedback'),
      icon: 'message-square',
      ref: { kind: 'note', id: n.id, composition: tl?.composition ?? undefined, label: n.text.slice(0, 18) },
    });
  // feedback reads as where it sits (like a file path) then what was said, so a big library stays findable
  for (const e of examples().slice().reverse())
    out.push({
      key: 'example:' + e.id,
      label: whereOf(e.scene, e.layer ?? e.track ?? (e.layers?.length ? e.layers.join(' ') : undefined)),
      detail: e.note,
      file: fileOf(e),
      verdict: e.verdict,
      thumb: e.still ? fileUrl(e.still) : undefined,
      group: tr('chat.g.feedback'),
      icon: e.verdict === 'good' ? 'thumbs-up' : 'thumbs-down',
      search: [
        e.verdict === 'good' ? 'good 好 正例' : 'bad 不好 反例',
        ...e.tags,
        ...(e.mentions ?? []).map((m) => '@' + m),
        e.address,
        e.reference,
        e.layer,
        e.track,
        e.asset,
        ...(e.layers ?? []),
      ]
        .filter(Boolean)
        .join(' '),
      ref: { kind: 'example', id: e.id, label: `${e.address ?? ''} ${e.note.slice(0, 12)}`.trim() },
    });
  for (const r of references())
    out.push({
      key: 'reference:' + r.path,
      label: r.name,
      detail: `${tr('chat.video')} · ${clock(r.duration)}${r.good.length ? ` · ${tr('chat.good_n', { n: r.good.length })}` : ''}${r.bad.length ? ` · ${tr('chat.bad_n', { n: r.bad.length })}` : ''}`,
      search: r.path,
      group: tr('chat.g.assets'),
      icon: 'video',
      ref: { kind: 'reference', id: r.path, label: r.name },
    });
  // a picture, a sound or subtitles in media/, by its file name
  for (const m of media())
    out.push({
      key: 'media:' + m.path,
      label: m.name,
      detail: tr(`chat.media.${m.kind}`),
      search: m.path,
      group: tr('chat.g.assets'),
      icon: ({ image: 'image', audio: 'mic', subtitle: 'type' } as const)[m.kind] ?? 'image',
      ref: { kind: 'media', id: m.path, label: m.name },
    });
  for (const a of info()?.assets ?? [])
    if (!tabs().some((t) => t.kind === 'asset' && t.name === a))
      out.push({ key: 'asset:' + a, label: a, detail: tr('chat.asset'), group: tr('chat.g.assets'), icon: 'shapes', ref: { kind: 'asset', id: a, label: a } });
  for (const s of tl?.scenes ?? [])
    out.push({
      key: 'scene:' + s.id,
      label: s.id,
      detail: tr('chat.scene_detail', { span: `${s.start.toFixed(1)}–${s.end.toFixed(1)} s` }),
      group: tr('chat.g.in_frame'),
      icon: 'film',
      ref: { kind: 'scene', id: s.id, label: s.id },
    });
  for (const t of tl?.tracks ?? [])
    for (const p of t.parts)
      out.push({
        key: `layer:${p.scene}/${p.layer}`,
        label: p.layer,
        detail: tr('chat.layer_detail', { scene: p.scene }),
        group: tr('chat.g.in_frame'),
        icon: 'component',
        ref: { kind: 'layer', id: p.layer, scene: p.scene, label: p.layer },
      });
  // every word must match the path, the description or the tags: "cta 不好", "teaser/endcard", "@agent"
  const words = query
    .toLowerCase()
    .split(/[\s+]+/)
    .filter(Boolean);
  const hits = out.filter((o) => words.every((w) => `${o.label} ${o.detail} ${o.search ?? ''}`.toLowerCase().includes(w)));
  // what is on screen now repeats in its own group further down: once is enough
  const seen = new Set(hits.filter((o) => o.key.startsWith('now:')).map((o) => o.key.replace(/^now:/, '')));
  // code files were matched by the server (fuzzy letters too), so they join after the words filter
  return rank([...hits.filter((o) => !seen.has(o.key)), ...codeOptions(query)], query).slice(0, 12);
}
/** How well an option matches what was typed: the label itself, its start, a word in it, then anywhere. */
function score(o: Option, query: string): number {
  const q = query.toLowerCase().trim();
  if (!q) return 0;
  const l = o.label.toLowerCase().replace(/^\//, '');
  if (l === q) return 4;
  if (l.startsWith(q)) return 3;
  if (l.includes(q)) return 2;
  return 1;
}
/** Best first; options stay together under their group, groups in the order of their best option. */
function rank(options: Option[], query: string): Option[] {
  const s = new Map(options.map((o, i) => [o.key, score(o, query) - i / 1e4]));
  const best = new Map<string, number>();
  for (const o of options) best.set(o.group, Math.max(best.get(o.group) ?? -Infinity, s.get(o.key)!));
  return [...options].sort(
    (a, b) => best.get(b.group)! - best.get(a.group)! || (a.group === b.group ? s.get(b.key)! - s.get(a.key)! : a.group.localeCompare(b.group)),
  );
}

/** How long (ms) after a composition ends an Enter is still taken as the one that ended it. */
const COMPOSED_MS = 80;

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
  // Enter sends or starts a new line, by the setting (Settings › Agent)
  // an Enter that confirms what an input method composes is the method's: it neither sends nor splits. It is heard a turn
  // after the press, when the composition it ended may be over already, so one that ended just now counts too
  let confirming = false;
  let confirmed: ReturnType<typeof setTimeout> | undefined;
  const composition = (composing: boolean) => {
    clearTimeout(confirmed);
    confirming = true;
    if (!composing) confirmed = setTimeout(() => (confirming = false), COMPOSED_MS);
  };
  // ↑ with nothing typed brings back what was sent before in this conversation, the newest first; ↓ goes back toward
  // the newest and then to what was there (as Tobs' composer does)
  const recall = recallKeys((older) => back(older));
  const ed = draftEditor((key) => {
    if (ed.composing || confirming) return;
    if (sends(key, sendKey())) void submit();
    else ed.run(command('splitBlock'));
  }, recall);
  cleanup(() => {
    clearTimeout(confirmed);
    ed.dispose();
  });
  // the words typed, and whether any were (chips alone can be sent: what they point at is the message)
  const words = signal(false);
  const skill = draftSkill;
  // an orchestrator takes the next message while it works: the server answers them in turn
  const busy = computed(() => chat()?.messages.at(-1)?.status === 'running' && !chat()?.orchestrator);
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
  const submit = async () => {
    // what is typed stays while a model is set up above, and goes once one is
    if (!sendable() || busy() || needsModel()) return;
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
    await send(t || (s ? `/${s}` : ''), s || undefined);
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
                      {o.thumb ? <Image src={o.thumb} class="h-full w-full object-cover" /> : <Icon name={o.icon} size={16} tone="muted-foreground" />}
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
            onCompositionChange={(e) => composition(e.composing)}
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
          <ApprovalPicker />
          {/* a long model name gives way (truncated) before the send button does; with no room, its mark alone */}
          <View class="min-w-0 shrink">
            <ModelMenu compact={boxWidth() < MODEL_ICON_BELOW} label={tr('chat.model')} testID="engine-pick" />
          </View>
          <If
            when={busy()}
            else={<IconButton icon="send" label={tr('chat.send')} variant="filled" onPress={submit} disabled={!sendable() || needsModel()} testID="send" />}
          >
            <IconButton icon="square" label={tr('chat.stop')} variant="tonal" onPress={stop} />
          </If>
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
              <Image src={p!.image!} class="absolute inset-0 h-full w-full object-cover" />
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
      <If when={!sessionsOpen()}>
        <AssignmentBar />
      </If>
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
                <Empty icon="message-square" title={tr('chat.empty')} body={tr('chat.empty_body')} />
                <Starters />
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
