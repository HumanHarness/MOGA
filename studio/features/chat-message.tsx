// One message of the conversation: what it quotes, the agent's reply as steps (words, thoughts, the tools it used)
// with its work summed up, the questions and permissions it asked, and taking a reply back. Split from chat.tsx.
import { refLook, elementLook, compositionIcon } from './labels';
import { computed, signal, Text, View } from 'nsh';
import { Button as Press, TextView } from 'nsh/base';
import { ReplyComparisons, ReplyText } from './reply-mentions';
import { Button, Hint, IconButton } from '../ui/button';
import { BrandIcon } from '../ui/brand';
import { Chip } from '../ui/chip';
import { cornersOf, ListCard } from '../ui/list';
import { TextField } from '../ui/field';
import { Dot } from '../ui/surface';
import { Icon } from '../ui/icon';
import { rpc, type Message, type Question, type Quote } from '../api';
import { openComposition } from './open-composition';
import {
  agentModels,
  chat,
  shownComposition,
  playhead,
  playing,
  selection,
  examples,
  quote,
  shownNotes,
  restoreTo,
  versions,
  replySteps,
  uiLocale,
  tellError,
  prefill,
} from '../store';
import { quoteLabel } from './describe';
import { Proposal } from './graph-focus';
import { baseName, aboutOf, Calls, iconOf, toolName, type Call } from './calls';
import { TurnChanges } from './review';
import { openComparison } from './version-grid';
import { showPlace } from './place';
import { comparisonsOf, placesOf } from './call-touches';
import { clock } from './compare-words';
import { showTurn, TurnFrames } from './turn-compare';
import { isOpen, PREVIEW } from '../panels';
import { refIcon } from './draft';
import { PromptPeek } from './prompt-peek';
import { t as tr } from 'nsh/i18n';
import { here, scoped } from '../scope';
import { tabTitle } from './chat-mentions';
import { Assignments, Reports, RoutedTo, sender } from './assignments';
import { Later, waits, withdrawMessage } from './held';
import { copy } from './copy';
import { RightMenu, type MenuEntries } from '../ui/menu';
import { limitText } from './model-limit';
import { offersPackage } from '../../core/package-offer';

/** A reply its model's service refused: rate limited or its quota used up, said plainly, with when to try again; the
 * service's own words and the log reference under it. */
function LimitNotice(props: { m: Message }) {
  const l = props.m.limit!;
  const said = limitText(l, agentModels(), uiLocale());
  return (
    <View class="gap-(--space-1) rounded-(--radius-sm) bg-surface-container-high px-(--space-3) py-(--space-2)" testID="reply-limit">
      <View class="flex-row items-center gap-(--space-2)">
        <Icon name={l.kind === 'quota' ? 'calendar-clock' : 'timer'} size={16} tone="destructive" />
        <Text class="min-w-0 flex-1 text-(length:--type-body-medium) leading-(--type-body-medium-line) font-medium text-foreground">{said.title}</Text>
      </View>
      <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-foreground">{said.hint}</Text>
      {l.detail || props.m.ref ? (
        <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">
          {[l.detail ? `${said.service}: ${l.detail}` : '', props.m.ref ? `(${props.m.ref})` : ''].filter(Boolean).join(' ')}
        </Text>
      ) : null}
    </View>
  );
}
import { repliedWith } from './model-menu';
import { money } from './usage';
import { errorWords } from './error-words';
import { Unknown } from './ask-unknown';

// replies taken back with 回到这条之前: the version to return to if that is undone
export const undo = scoped<Record<string, string>>({});
/** The words selected in the conversation (its list is one selectable view, features/chat-list.tsx): a right click on a
 * message offers to copy them first. Empty once nothing is selected. */
export const picked = scoped('');
export const ENGINE_NAME: Record<string, string> = { claude: 'Claude Code', codex: 'Codex', deepseek: 'DeepSeek' };
/** Shows a quoted moment again: its composition at its time, with the region that was circled. */
export function revisit(q: Quote) {
  if (q.kind !== 'moment') return;
  if (q.composition !== shownComposition()) openComposition(q.composition);
  playing.set(false);
  playhead.set(q.t);
  selection.set({ scope: 'frame', t: q.t, region: q.region, layers: q.layers, label: quoteLabel(q, examples(), shownNotes()) });
}

export function QuoteCard(props: { q: Quote; mine: boolean }) {
  const all = chat()?.messages ?? [];
  const q = props.q;
  const text = q.kind === 'message' ? (q.excerpt ?? all.find((m) => m.id === q.message)?.text ?? '') : quoteLabel(q, examples(), shownNotes());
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

/** A code block in a reply shows a copy button while the pointer is over it (NSH's own, which copies and shows a check). */
const CODE_ACTIONS = [{ id: 'copy' }];

// a reply's Markdown at the conversation's size: body text, small headings, compact lists and code
// a reply's words, its thoughts and what it said along the way: one type role, body-medium
export const ANSWER = 'text-(length:--type-body-medium) leading-(--type-body-medium-line) tracking-(--type-body-medium-tracking)';
export const MD = {
  paragraph: ANSWER,
  heading: `mt-(--space-3) ${ANSWER} font-semibold`,
  list: 'gap-(--space-1)',
  code: 'rounded-(--radius-sm) bg-surface-container-high px-(--space-2) text-(length:--type-body-small) leading-(--type-body-small-line)',
  codeBlock: 'rounded-(--radius) text-(length:--type-body-small) leading-(--type-body-small-line)',
};
export type Step = { kind: 'text'; text: string } | { kind: 'thinking'; text: string } | { kind: 'tools'; calls: Call[] };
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
export function Thought(props: { text: string; running: boolean }) {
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

export const count = (n: number) => (n >= 10000 ? `${Math.round(n / 1000)}k` : n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n));
/** Under a finished reply: tokens in and out, how fast it wrote, how long it took (what the engine reported), and what
 * it cost (≈ when worked out at the official prices, as the usage page says it). */
export function statsOf(u: NonNullable<Message['usage']>) {
  const parts: string[] = [];
  if (u.input) parts.push(tr('chat.tokens_in', { n: count(u.input) }));
  if (u.output) parts.push(tr('chat.tokens_out', { n: count(u.output) }));
  if (u.output && u.ms) parts.push(tr('chat.tps', { n: (u.output / (u.ms / 1000)).toFixed(1) }));
  if (u.ms) parts.push(tr('chat.took', { n: (u.ms / 1000).toFixed(1) }));
  if (u.cost !== undefined) parts.push(tr('chat.cost', { n: `${u.costSource === 'price' ? '≈' : ''}${money(u.cost)}` }));
  return parts.join(' · ');
}

/** What a reply did along the way, in order: each thought, its tool calls (a row each, or grouped, as Settings says),
 * and what it said between them, all in the answer's type. */
export function StepList(props: { m: Message; steps: Step[]; running: boolean }) {
  return (
    <View class="gap-(--space-3)" testID="reply-steps">
      {/* a step keeps its row by its place and kind: the text being written stays one TextView, which reads again only
          the block being written; only the last step is still coming */}
      <Each of={props.steps} key={(s, i) => `${i}:${s.kind}`}>
        {(step, i) => {
          const last = () => props.running && i() === props.steps.length - 1;
          const kind = step().kind;
          if (kind === 'tools') return <Calls calls={(step() as Extract<Step, { kind: 'tools' }>).calls} m={props.m} grouped={replySteps() === 'groups'} />;
          const text = () => (step() as Extract<Step, { kind: 'text' | 'thinking' }>).text;
          if (kind === 'thinking') return <Thought text={text()} running={last()} />;
          return (
            <ReplyText markdown={text()} options={{ streaming: last() }} class={`${ANSWER} text-foreground`} classes={MD} codeBlockActions={CODE_ACTIONS} />
          );
        }}
      </Each>
    </View>
  );
}

/** The step a running reply is on, as one short line: the tool it is calling and on what, or that it is thinking. */
export function nowDoing(steps: Step[]): string {
  const last = [...steps].reverse().find((s) => s.kind !== 'text');
  if (!last) return tr('chat.answering');
  if (last.kind === 'thinking') return tr('chat.thought');
  const c = last.calls[last.calls.length - 1]!;
  return [toolName(c.name), aboutOf(c)].filter(Boolean).join(' · ');
}

/** How long a reply took and how many tools it called, for the line over its work. */
export function workSummary(m: Message, steps: Step[]): string {
  const calls = steps.reduce((n, s) => n + (s.kind === 'tools' ? s.calls.length : 0), 0);
  return [calls ? tr('chat.work_tools', { n: calls }) : '', m.usage?.ms ? tr('chat.took', { n: (m.usage.ms / 1000).toFixed(1) }) : '']
    .filter(Boolean)
    .join(' · ');
}

/** The work of a reply above its answer: a line that says the step it is on (or, once done, what it took), then the
 * thoughts and calls in order; the line folds them away. */
export function Work(props: { m: Message; steps: Step[] }) {
  // open while the reply runs, folded once its answer is in (as Claude Code folds a turn's steps), unless the person
  // opened or folded it themselves
  const chosen = signal<boolean | null>(null);
  const running = () => props.m.status === 'running';
  const folded = () => chosen() ?? !running();
  return (
    <View class="gap-(--space-2)" testID="reply-work">
      <Press
        onPress={() => chosen.set(!folded())}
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
export function partsOf(m: Message) {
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
export function Reply(props: { m: Message }) {
  // worked out once per change of the message, and read by the parts that follow it
  const parts = computed(() => partsOf(props.m));
  const places = computed(() => (props.m.status === 'done' ? placesOf(props.m.tools ?? []) : []));
  const comparisons = computed(() => (props.m.status === 'done' ? comparisonsOf(props.m.tools ?? []) : []));
  const running = () => props.m.status === 'running';
  return (
    <View class="gap-(--space-4)">
      <ReplyComparisons.Provider value={comparisons}>
        <If when={parts().work.length}>
          <Work m={props.m} steps={parts().work} />
        </If>
        <If when={running() && !props.m.text && !props.m.tools?.length && !props.m.thinking?.length}>
          <Text class={`${ANSWER} text-muted-foreground`}>{tr('chat.thinking')}</Text>
        </If>
        <Each of={parts().answer} key="index">
          {(step, k) => (
            <ReplyText
              markdown={step().kind === 'text' ? (step() as Extract<Step, { kind: 'text' }>).text : ''}
              options={{ streaming: running() && k() === parts().answer.length - 1 }}
              class={`${ANSWER} text-foreground`}
              classes={MD}
              codeBlockActions={CODE_ACTIONS}
            />
          )}
        </Each>
      </ReplyComparisons.Provider>
      <Each
        of={
          props.m.status === 'done'
            ? (props.m.tools ?? []).filter(
                (c) => baseName(c.name) === 'element_params' && c.ok && c.input && typeof c.input === 'object' && 'proposeMapping' in c.input,
              )
            : []
        }
        key="index"
      >
        {(c) => <Proposal input={c().input} />}
      </Each>
      <Each of={places()} key="index">
        {(item, i) => (
          <View class="flex-row">
            <Chip
              icon={item().diff ? 'git-compare' : item().element ? elementLook(item().element!, item().composition).icon : compositionIcon(item().composition)}
              tone="primary"
              label={[
                item().composition,
                item().element && [item().element, item().attr].filter(Boolean).join('.'),
                item().diff && tr('review.compare'),
                item().t !== undefined && clock(item().t!),
              ]
                .filter(Boolean)
                .join(' · ')}
              onPress={() =>
                void showPlace({
                  tab: { kind: 'composition', name: item().composition },
                  element: item().element,
                  attr: item().attr,
                  diff: item().diff,
                  t: item().t,
                })
              }
              testID={`reply-place-${props.m.id}-${i()}`}
            />
          </View>
        )}
      </Each>
      <Each of={comparisons()} key="index">
        {(item, i) => (
          <View class="flex-row">
            <Chip
              icon="layout-grid"
              tone="primary"
              label={[
                tr('review.compare'),
                item()
                  .compare.map((s) => s.title ?? s.branch ?? `${s.composition} (${s.version.slice(-6)})`)
                  .join(tr('common.list_sep')),
                clock(item().t ?? 0),
              ].join(' · ')}
              onPress={() => openComparison(item().compare, item().t)}
              testID={`reply-compare-${props.m.id}-${i()}`}
            />
          </View>
        )}
      </Each>
    </View>
  );
}

/** What the agent asks the person before it goes on (a request of one sentence leaves the film's length or look open):
 * each question with its options as chips to tap (one, or several where it says so) and a field for their own words;
 * 发送 hands the answers back and the turn goes on, 跳过 leaves them to the agent. Once answered, what was said. The agent
 * does not wait: with no answer it goes on with the first option, which it recommends, and an answer given later still
 * reaches it, so the card stays open after its turn. */
/** A radio (one answer: a ring, a dot in it once picked) or a checkbox (several: a square, a check in it once picked). */
function Mark(props: { multi: boolean; on: boolean }) {
  const name = () => (props.multi ? (props.on ? 'square-check' : 'square') : props.on ? 'circle-dot' : 'circle');
  return (
    <View testID={`${props.multi ? 'checkbox' : 'radio'}${props.on ? '-on' : ''}`}>
      <Icon name={name()} size={18} tone={props.on ? 'on-primary-container' : 'muted-foreground'} />
    </View>
  );
}

export function Questions(props: { a: NonNullable<Message['asks']>[number]; questions: Question[]; running: boolean }) {
  const a = props.a;
  const qs = props.questions;
  // per question: the labels picked, and what the person wrote instead of (or besides) them
  const picked = signal<Record<string, string[]>>({});
  const own = signal<Record<string, string>>({});
  const sent = signal(false);
  const open = () => a.allow === undefined && !sent();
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
    await rpc('answer_agent', { chat: c.id, ask: a.id, allow: !skip, ...(answers ? { answers } : {}) }, w).catch((e: Error) =>
      w.run(() => {
        sent.set(false);
        tellError(errorWords(e), e);
      }),
    );
  };
  return (
    <View class={`gap-(--space-3) rounded-(--radius) ${open() ? 'bg-surface-container-high px-(--space-4) py-(--space-3)' : ''}`} testID={`ask-${a.id}`}>
      <View class="flex-row items-center gap-(--space-2)">
        <Icon name="message-circle-question-mark" size={16} tone={open() ? 'foreground' : 'muted-foreground'} />
        <Text class={`${ANSWER} font-medium text-foreground`}>{open() ? tr('chat.questions') : a.answers ? tr('chat.answered') : tr('chat.skipped')}</Text>
      </View>
      <If when={open()}>
        <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground" testID="ask-goes-on">
          {qs.some(offersPackage) ? tr('chat.questions_go_on_without') : tr('chat.questions_go_on')}
        </Text>
      </If>
      {qs.map((q, n) => (
        <View class="gap-(--space-2)" testID={`question-${n}`}>
          <View class="flex-row flex-wrap items-center gap-(--space-2)">
            {q.header ? <Chip label={q.header} size="sm" tone={open() ? 'raised' : 'neutral'} /> : null}
            <Text class={`${ANSWER} min-w-0 flex-1 text-foreground`}>{q.question}</Text>
          </View>
          <If
            when={open()}
            else={
              <Text class={`${ANSWER} ${a.answers?.[q.question] ? 'text-foreground' : 'text-muted-foreground'}`} testID="question-answer">
                {a.answers?.[q.question] ?? tr('chat.left_to_agent')}
              </Text>
            }
          >
            {/* a list card: each option a row of its own, a radio (one answer) or a checkbox (several) at its start, the
                person's own answer the last row, running onto more lines */}
            <ListCard testID={`options-${n}`}>
              {q.options.map((o, k) => (
                <Press
                  onPress={() => pick(q, o.label)}
                  accessibilityLabel={o.label}
                  role={q.multiSelect ? 'checkbox' : 'radio'}
                  selected={on(q, o.label)}
                  class={`flex-row items-start gap-(--space-3) px-(--space-4) py-(--space-3) ${cornersOf(k, q.options.length + 1)} ${
                    on(q, o.label) ? 'bg-primary-container' : 'bg-surface-container-low hover:bg-surface-container-highest'
                  }`}
                  testID={`option-${n}-${k}`}
                >
                  <View class="pt-(--space-1)">
                    <Mark multi={!!q.multiSelect} on={on(q, o.label)} />
                  </View>
                  <View class="min-w-0 flex-1 gap-(--space-1)">
                    <View class="flex-row flex-wrap items-center gap-(--space-2)">
                      <Text class={`${ANSWER} font-medium ${on(q, o.label) ? 'text-on-primary-container' : 'text-foreground'}`}>{o.label}</Text>
                      {k === 0 ? <Chip label={tr('chat.recommended')} size="sm" tone="raised" /> : null}
                    </View>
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
              <View class={`bg-surface-container-low pl-(--space-7) ${cornersOf(q.options.length, q.options.length + 1)}`}>
                <TextField
                  value={own()[q.question] ?? ''}
                  onChange={(v) => own.set({ ...own(), [q.question]: v })}
                  onSubmit={() => ready() && void send()}
                  multiline
                  sendKey="mod-enter"
                  bare
                  label={tr('chat.own_answer')}
                  placeholder={tr('chat.own_answer')}
                  testID={`own-${n}`}
                />
              </View>
            </ListCard>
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
export function Asked(props: { a: NonNullable<Message['asks']>[number]; running: boolean }) {
  const a = props.a;
  if (a.questions) return <Questions a={a} questions={a.questions} running={props.running} />;
  const answer = async (allow: boolean) => {
    const c = chat();
    if (!c) return;
    const w = here();
    await rpc('answer_agent', { chat: c.id, ask: a.id, allow }, w).catch((e: Error) => w.run(() => tellError(errorWords(e), e)));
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

/** The model that answered, as the composer's model button shows it: its maker's mark and its short name, the model
 * in full and who served it in the tooltip. */
function ReplyModel(props: { m: Message }) {
  const who = () => repliedWith(props.m, ENGINE_NAME[props.m.engine ?? ''] ?? 'Agent');
  return (
    <View class="min-w-0 flex-row items-center gap-(--space-1)" accessibilityLabel={who().full} tooltip={<Hint>{who().full}</Hint>} testID="reply-model">
      <BrandIcon brand={who().brand} size={16} />
      <Text class="truncate text-(length:--type-label-small) leading-(--type-label-small-line) text-muted-foreground">{who().short}</Text>
    </View>
  );
}

/** Whether a reply's change can be taken back (回到这条之前), or that was done and can be undone. */
const revertable = (m: Message) =>
  m.role !== 'user' && !!m.checkpoint && m.status !== 'running' && !!(undo()[m.id] || versions().some((c) => c.author.by?.message === m.id));
/** Goes back to before a reply's change, or, when that was just done, back to where it was. */
async function revert(m: Message) {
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
}

/** A message's right-click menu: copy the words selected in the conversation or all of its own, quote it, write it again
 * (the person's own), take back a reply's change or a message still waiting to go in. */
function messageMenu(m: Message): MenuEntries {
  const mine = m.role === 'user';
  const words = picked().trim();
  return [
    words && {
      label: tr('menu.message.copy_selection'),
      icon: 'copy',
      onSelect: () => void copy(words, tr('menu.message.selection')),
      testID: 'message-copy-selection',
    },
    m.text && { label: tr('menu.message.copy'), icon: 'copy', onSelect: () => void copy(m.text, tr('menu.message.what')), testID: `message-copy-${m.id}` },
    {
      label: tr('chat.quote_message'),
      icon: 'quote',
      onSelect: () => quote({ kind: 'message', message: m.id, excerpt: m.text.slice(0, 120) }),
      testID: `message-quote-${m.id}`,
    },
    mine && m.text && { label: tr('menu.message.edit'), icon: 'square-pen', onSelect: () => prefill.set(m.text), testID: `message-edit-${m.id}` },
    { type: 'separator' },
    revertable(m) && {
      label: undo()[m.id] ? tr('chat.undo_revert') : tr('chat.revert'),
      icon: 'undo-2',
      onSelect: () => void revert(m),
      testID: `message-revert-${m.id}`,
    },
    mine && waits(m) && { label: tr('chat.later_withdraw'), icon: 'x', onSelect: () => void withdrawMessage(m), testID: `message-withdraw-${m.id}` },
  ];
}

/** A question card's row key: the same while it waits, new once answered. A permission also turns with its turn's end,
 * which closes it. */
const askKey = (x: { a: NonNullable<Message['asks']>[number]; running: boolean }) =>
  x.a.questions ? `${x.a.id}:${x.a.allow}` : `${x.a.id}:${x.a.allow}:${x.running}`;

export function Bubble(props: { m: Message }) {
  // the row stays while its message changes (a reply streaming in, a question answered): read it where it is used, so
  // only what changed is drawn again; who sent it never changes
  const m = () => props.m;
  if (props.m.from === 'report') return <Reports m={m()} />;
  const mine = props.m.role === 'user';
  return (
    // only what the person said is a bubble; a reply is Markdown on the panel's ground at its full width
    <RightMenu items={() => messageMenu(m())}>
      <View class={`gap-(--space-2) ${mine ? 'items-end pl-(--space-9)' : 'items-stretch'}`} testID={`message-${m().role}`}>
        <View class={mine ? 'max-w-full gap-(--space-3) rounded-(--radius-lg) bg-primary-container px-(--space-4) py-(--space-3)' : 'gap-(--space-3)'}>
          {(m().quotes ?? []).map((q) => (
            <PromptPeek quote={q} chat={chat()?.id}>
              <QuoteCard q={q} mine={mine} />
            </PromptPeek>
          ))}
          <If when={m().skill || m().refs?.length}>
            <View class="flex-row flex-wrap gap-(--space-2)">
              {m().skill ? <Chip label={`/${m().skill}`} icon="slash" tone="primary" /> : null}
              {(m().refs ?? []).map((r) =>
                refIcon(r) ? (
                  <PromptPeek mention={r} chat={chat()?.id}>
                    <Chip
                      label={r.focus ? tr('chat.looking_at', { name: tabTitle(r.kind, r.id) }) : (r.label ?? r.id)}
                      icon={r.focus ? 'app-window' : refIcon(r)}
                      ink={r.focus ? undefined : refLook(r).ink}
                    />
                  </PromptPeek>
                ) : (
                  // an older conversation may mention a kind MOGA no longer has (a website): only its name is left
                  <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-on-primary-container">{`@${r.label ?? r.id}`}</Text>
                ),
              )}
            </View>
          </If>
          <If when={mine && m().text}>
            <Text class="text-(length:--type-body-medium) leading-(--type-body-medium-line) text-on-primary-container">{m().text}</Text>
          </If>
          {/* the reply: its work folded (a card, or a line), then the answer in full */}
          <If when={!mine}>
            <Reply m={m()} />
          </If>
          <If when={!mine && chat()?.orchestrator}>
            <Assignments m={m()} />
          </If>
          <If
            when={m().limit}
            else={
              <If
                when={m().unknown}
                else={
                  <If when={m().error}>
                    <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-destructive">
                      {((e) => (m().ref ? `${e} (${m().ref})` : e))(m().code ? errorWords(m()) : m().error)}
                    </Text>
                  </If>
                }
              >
                <Unknown m={m()} />
              </If>
            }
          >
            <LimitNotice m={m()} />
          </If>
          {/* each question kept while it waits, so what the person picked or typed stays as the reply goes on; drawn again
              once it is answered (and a permission once its turn ends) */}
          <Each of={(m().asks ?? []).map((a) => ({ a, running: m().status === 'running' }))} key={askKey}>
            {(x) => <Asked a={x().a} running={x().running} />}
          </Each>
          {/* whether the reply is still coming, and once it is done what it took */}
          <If when={!mine && m().status === 'running'}>
            <View class="flex-row items-center gap-(--space-2)" testID="reply-streaming">
              <Dot tone="primary" />
              <Text class="text-(length:--type-label-small) leading-(--type-label-small-line) text-muted-foreground">{tr('chat.answering')}</Text>
            </View>
          </If>
          <If when={!mine && m().status === 'done' && m().usage && statsOf(m().usage ?? {})}>
            <Text class="tabular-nums text-(length:--type-label-small) leading-(--type-label-small-line) text-muted-foreground" testID="reply-stats">
              {statsOf(m().usage ?? {})}
            </Text>
          </If>
        </View>
        <If when={mine && m().to?.length}>
          <RoutedTo m={m()} />
        </If>
        <View class="flex-row items-center gap-(--space-2) px-(--space-2)">
          {mine ? (
            <Text class="text-(length:--type-label-small) leading-(--type-label-small-line) text-muted-foreground">{sender(m())}</Text>
          ) : (
            <ReplyModel m={m()} />
          )}
          <Each of={mine && m().later ? [m()] : []}>{(x) => <Later m={x()} />}</Each>
          <IconButton
            icon="quote"
            label={tr('chat.quote_message')}
            size="sm"
            onPress={() => quote({ kind: 'message', message: m().id, excerpt: m().text.slice(0, 120) })}
            testID={`quote-${m().id}`}
          />
          <If when={revertable(m())}>
            <Press
              onPress={() => void revert(m())}
              accessibilityLabel={undo()[m().id] ? tr('chat.undo_revert_long') : tr('chat.revert_long')}
              class="flex-row items-center gap-(--space-1) rounded-(--radius-sm) px-(--space-2) py-(--space-1) hover:bg-accent"
              testID={`before-${m().id}`}
            >
              <Icon name="undo-2" size={16} tone="primary" />
              <Text class="text-(length:--type-label-small) leading-(--type-label-small-line) font-medium text-primary">
                {undo()[m().id] ? tr('chat.undo_revert') : tr('chat.revert')}
              </Text>
            </Press>
          </If>
        </View>
        {/* with no preview on screen, the reply's change before and after (features/turn-compare.tsx); then each element
          it changed, to keep or take back on its own (features/review.tsx) */}
        {/* these read the message once: drawn again when it changes (a reply's own row, while it runs) */}
        <Each of={!mine && m().checkpoint ? [m()] : []}>{(x) => <TurnFrames m={x()} />}</Each>
        <Each of={!mine && m().checkpoint && m().status !== 'running' ? [m()] : []}>
          {(x) => <TurnChanges m={x()} compare={isOpen(PREVIEW) ? undefined : () => showTurn(x())} />}
        </Each>
      </View>
    </RightMenu>
  );
}
