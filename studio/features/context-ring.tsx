// Beside the composer's model: a ring of how full the conversation's context is, as Tobs' composer shows it. Pressed,
// it opens what fills the context (chat_context): a bar of the parts, then each part with its tokens and share (the
// system prompt, tool definitions, the person's words, skills, quotes, @-mentions, the composition's index, a compacted
// summary, replies, thinking, and every tool the agent called with how often and how much it brought in). Beside the
// ring, what the conversation cost so far in money (an orchestrator's assignments included), once it cost anything.
import { Canvas, computed, effect, Scroll, signal, Text, token, View } from 'nsh';
import { Popover } from 'nsh/base';
import { t as tr } from 'nsh/i18n';
import { op, type ContextSource, type ContextUsage } from '../api';
import { Hint } from '../ui/button';
import { chat, sendingPick, sendingTo } from '../store';
import { here, scoped } from '../scope';

/** The ring's size and stroke, in px. */
const SIZE = 18;
const STROKE = 2.5;
/** A conversation this full of its window says so in the ring's colour. */
const FULL = 0.9;
/** How many of the tools the agent called are listed by name. */
const TOOL_ROWS = 5;

const compact = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 });
const tokens = (n: number) => compact.format(n);
const usd = new Intl.NumberFormat('en', { style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 2 });
/** Dollars, to the cent; under a cent (a cheap model's few calls) to a hundredth of one, so it never reads as nothing. */
export const money = (n: number) => (n > 0 && n < 0.01 ? `$${n < 0.0001 ? '<0.0001' : n.toFixed(4)}` : usd.format(n));
const percent = (share: number) => (share > 0 && share < 0.01 ? '<1%' : `${Math.round(share * 100)}%`);

/** Each part's colour: the Studio's label colours, one for each kind of thing. */
const BG: Record<ContextSource, string> = {
  system: 'bg-muted-foreground',
  tools: 'bg-label-purple',
  input: 'bg-primary',
  skills: 'bg-label-teal',
  quotes: 'bg-label-amber',
  references: 'bg-label-pink',
  composition: 'bg-label-green',
  summary: 'bg-secondary',
  replies: 'bg-label-clay',
  thinking: 'bg-tertiary',
  'tool-calls': 'bg-label-blue',
};

/** The context of the conversation open (or what a new one starts with), read again as its turns start and end. */
const usage = scoped<ContextUsage | null>(null);
const failed = scoped(false);
const open = scoped(false);

/** How full: normal, near (the api engines compact it before the next turn), full (most of the window). */
export function ringLevel(u: ContextUsage | null): 'normal' | 'near' | 'full' {
  if (!u || u.window <= 0) return 'normal';
  if (u.used >= u.window * FULL) return 'full';
  if (u.compactAt && u.used >= u.compactAt) return 'near';
  return 'normal';
}

function Ring(props: { share: number; level: 'normal' | 'near' | 'full' }) {
  return (
    <Canvas
      style={{ width: SIZE, height: SIZE }}
      draw={(cx, size) => {
        const r = (Math.min(size.width, size.height) - STROKE) / 2;
        const mid = size.width / 2;
        cx.clearRect(0, 0, size.width, size.height);
        cx.lineWidth = STROKE;
        cx.lineCap = 'round';
        // the track: the muted text colour, faint, so it reads on the composer's surface in both schemes
        cx.globalAlpha = 0.35;
        cx.strokeStyle = token('muted-foreground') as string;
        cx.beginPath();
        cx.arc(mid, size.height / 2, r, 0, Math.PI * 2);
        cx.stroke();
        cx.globalAlpha = 1;
        const share = Math.max(0, Math.min(1, props.share));
        if (share <= 0) return;
        // a sliver still shows: a context with anything in it is never drawn empty
        const sweep = Math.max(0.04, share) * Math.PI * 2;
        cx.strokeStyle = token(props.level === 'full' ? 'destructive' : props.level === 'near' ? 'tertiary' : 'primary') as string;
        cx.beginPath();
        cx.arc(mid, size.height / 2, r, -Math.PI / 2, -Math.PI / 2 + sweep);
        cx.stroke();
      }}
    />
  );
}

export function ContextRing(props: { testID?: string }) {
  // what decides the context: the conversation, how many messages it has and whether the last is still being made,
  // and (for a new one) who answers it
  const key = computed(() => {
    const c = chat();
    const last = c?.messages.at(-1);
    return JSON.stringify([c?.id, c?.messages.length, last?.status, last?.context?.tokens, c ? null : sendingTo(), c ? null : sendingPick()]);
  });
  let asked = 0;
  const load = () => {
    const w = here();
    const c = chat();
    const engine = sendingTo();
    const pick = sendingPick();
    const n = ++asked;
    void op<ContextUsage>('chat_context', c ? { chat: c.id } : { ...(engine ? { engine } : {}), ...pick })
      .then((u) => n === asked && w.run(() => (usage.set(u), failed.set(false))))
      .catch(() => n === asked && w.run(() => failed.set(true)));
  };
  effect(() => {
    key();
    load();
  });
  const share = () => {
    const u = usage();
    return u && u.window > 0 ? u.used / u.window : 0;
  };
  const spent = () => usage()?.cost?.total ?? 0;
  const label = () => {
    const u = usage();
    if (!u) return tr('context.title');
    const said = tr('context.label', { used: tokens(u.used), window: tokens(u.window), percent: percent(share()) });
    return spent() > 0 ? `${said} · ${tr('context.cost_label', { cost: money(spent()) })}` : said;
  };
  return (
    <Popover
      open={open()}
      onOpenChange={({ open: o }) => {
        open.set(o);
        if (o) load();
      }}
      placement="top"
      align="start"
      offset={6}
      margin={8}
      popupClass="w-80 rounded-(--radius) bg-surface-container-highest p-(--space-4) shadow-lg"
      trigger={
        <View
          testID={props.testID}
          accessibilityLabel={label()}
          tooltip={<Hint off={open()}>{label()}</Hint>}
          class={`h-8 min-w-8 flex-row items-center justify-center gap-(--space-1) rounded-(--radius-full) ${spent() > 0 ? 'px-(--space-2)' : ''} ${open() ? 'bg-secondary-container' : 'hover:bg-accent'}`}
        >
          <Ring share={share()} level={ringLevel(usage())} />
          <If when={spent() > 0}>
            <Text class={`${SMALL} tabular-nums text-muted-foreground`} testID="context-cost-chip">
              {money(spent())}
            </Text>
          </If>
        </View>
      }
    >
      <Breakdown />
    </Popover>
  );
}

const SMALL = 'text-(length:--type-body-small) leading-(--type-body-small-line)';
const MEDIUM = 'text-(length:--type-body-medium) leading-(--type-body-medium-line)';

function Breakdown() {
  const showAll = signal(false);
  return (
    <View class="gap-(--space-3)" testID="context-breakdown">
      <View class="flex-row items-baseline justify-between gap-(--space-2)">
        <Text class="text-(length:--type-title-small) leading-(--type-title-small-line) font-medium text-foreground">{tr('context.title')}</Text>
        <If when={usage()}>
          <Text class={`${SMALL} tabular-nums text-muted-foreground`} testID="context-total">
            {tr('context.used', { used: tokens(usage()!.used), window: tokens(usage()!.window) })} ·{' '}
            {percent(usage()!.window ? usage()!.used / usage()!.window : 0)}
          </Text>
        </If>
      </View>
      <If when={usage()} else={<Text class={`${SMALL} text-muted-foreground`}>{failed() ? tr('context.unavailable') : '…'}</Text>}>
        <If when={usage()!.parts.length} else={<Text class={`${SMALL} text-muted-foreground`}>{tr('context.empty')}</Text>}>
          {/* the parts side by side, each as wide as its share */}
          <View class="h-2 flex-row overflow-hidden rounded-(--radius-full)" testID="context-bar">
            {usage()!.parts.map((p) => (
              <View class={`h-2 min-w-1 ${BG[p.source]}`} style={{ flexGrow: p.tokens, flexBasis: 0 }} />
            ))}
          </View>
          <Scroll class="max-h-96" contentClass="gap-(--space-1)">
            {usage()!.parts.map((p) => {
              const total = usage()!.parts.reduce((n, x) => n + x.tokens, 0) || 1;
              const tools = p.tools ?? [];
              const shown = showAll() ? tools : tools.slice(0, TOOL_ROWS);
              return (
                <View class="gap-(--space-1)" testID={`context-part-${p.source}`}>
                  <View class="h-7 flex-row items-center gap-(--space-2)">
                    <View class={`h-2.5 w-2.5 rounded-(--radius-xs) ${BG[p.source]}`} />
                    <Text class={`min-w-0 flex-1 truncate ${MEDIUM} text-foreground`}>{tr(`context.part.${p.source}`)}</Text>
                    <Text class={`${SMALL} tabular-nums text-muted-foreground`}>
                      {tokens(p.tokens)} · {percent(p.tokens / total)}
                    </Text>
                  </View>
                  {shown.map((t) => (
                    <View class="h-6 flex-row items-center gap-(--space-2) pl-(--space-5)" testID={`context-tool-${t.name}`}>
                      <Text class={`min-w-0 flex-1 truncate font-mono tabular-nums ${SMALL} text-muted-foreground`}>
                        {t.calls > 1 ? tr('context.tool_calls', { name: t.name, count: t.calls }) : t.name}
                      </Text>
                      <Text class={`${SMALL} tabular-nums text-muted-foreground`}>{tokens(t.tokens)}</Text>
                    </View>
                  ))}
                  <If when={!showAll() && tools.length > TOOL_ROWS}>
                    <View class="h-6 flex-row items-center pl-(--space-5)">
                      <Text
                        class={`${SMALL} tabular-nums text-primary hover:underline`}
                        onPress={() => showAll.set(true)}
                        accessibilityRole="button"
                        testID="context-tools-more"
                      >
                        {tr('context.tools_more', { count: tools.length - TOOL_ROWS })}
                      </Text>
                    </View>
                  </If>
                </View>
              );
            })}
          </Scroll>
        </If>
        <If when={usage()!.cost && usage()!.cost!.calls > 0}>
          <Cost />
        </If>
        <View class="gap-(--space-1)">
          <Text class={`${SMALL} text-muted-foreground`}>{usage()!.measured ? tr('context.measured') : tr('context.estimated')}</Text>
          <If when={usage()!.compactAt}>
            <Text class={`${SMALL} text-muted-foreground`}>{tr('context.compact_at', { tokens: tokens(usage()!.compactAt!) })}</Text>
          </If>
          <If when={usage()!.windowFrom === 'guess'}>
            <Text class={`${SMALL} text-muted-foreground`}>
              {tr('context.window_guess', { model: usage()!.model ?? usage()!.engine, window: tokens(usage()!.window) })}
            </Text>
          </If>
        </View>
      </If>
    </View>
  );
}

/** What the conversation cost so far: the total, and with assignments its own part and theirs. */
function Cost() {
  const c = () => usage()!.cost!;
  const row = (label: string, value: number, testID: string, strong = false) => (
    <View class="h-7 flex-row items-center gap-(--space-2)" testID={testID}>
      <Text class={`min-w-0 flex-1 truncate ${strong ? MEDIUM + ' text-foreground' : SMALL + ' pl-(--space-3) text-muted-foreground'}`}>{label}</Text>
      <Text class={`tabular-nums ${strong ? MEDIUM + ' font-medium text-foreground' : SMALL + ' text-muted-foreground'}`}>{money(value)}</Text>
    </View>
  );
  return (
    <View class="gap-(--space-1) rounded-(--radius-sm) bg-surface-container-high px-(--space-3) py-(--space-2)" testID="context-cost">
      {row(tr('context.cost'), c().total, 'context-cost-total', true)}
      <If when={c().assignments.count > 0}>
        {row(tr('context.cost_own'), c().own, 'context-cost-own')}
        {row(tr('context.cost_assignments', { count: c().assignments.count }), c().assignments.cost, 'context-cost-assignments')}
      </If>
      <If when={c().atPrice}>
        <Text class={`${SMALL} text-muted-foreground`}>{tr('context.cost_at_price')}</Text>
      </If>
      <If when={c().subscription}>
        <Text class={`${SMALL} text-muted-foreground`}>{tr('context.cost_subscription')}</Text>
      </If>
      <If when={c().unpriced > 0}>
        <Text class={`${SMALL} tabular-nums text-muted-foreground`}>{tr('context.cost_unpriced', { count: c().unpriced })}</Text>
      </If>
    </View>
  );
}
