// What a pick gives the agent, before it is sent (#1722): one group of chips for each quoted moment, in a row above the
// words. The first says when and where; after it each element, the region and the keyframes, each its own chip, and
// taking one out takes it out of what is sent. Resting on a chip, or pressing it (a finger, Space), opens the very words
// the agent gets for that part (prompt_preview, cut from what chat_send sends), under a line that says it plainly.
import { partName } from '../../core/page-parts.ts';
import { computed, Scroll, signal, Text, View, type JSX } from 'nsh';
import { Button as Press, HoverCard } from 'nsh/base';
import { t as tr } from 'nsh/i18n';
import type { PromptElement, PromptParts } from '../../core/types';
import { rpc, type Quote, type Ref } from '../api';
import { here } from '../scope';
import { draftQuotes } from '../store';
import { Chip } from '../ui/chip';
import type { IconName, Tone } from '../ui/icon';
import { attrLabel } from './attr-labels';
import { elementLook, layerName } from './labels';
import { LOOK } from '../ui/labels';
import { nodeWords, span } from './draft';
import { coverOf, lastOf, without, type Moment } from './quote-parts';

/** The most elements a group shows before the rest fold into +N, and the most lines a card shows before they do. */
const SHOWN = 4;
const LINES = 8;
const s2 = (t: number) => t.toFixed(2);
const stretch = (x: { start: number; end?: number }) => (x.end === undefined ? s2(x.start) : `${s2(x.start)}–${s2(x.end)}`);

/** A chip whose words open on a rest or a press: `say` in a line, then `text`, cut at LINES until all is asked for. */
export function PartChip(props: {
  label: string;
  icon: IconName;
  ink?: Tone;
  say: string;
  text: string | undefined;
  cover?: { from: number; width: number } | null;
  onRemove?: () => void;
  onOpen?: () => void;
  testID: string;
}) {
  const open = signal(false);
  const all = signal(false);
  const lines = computed(() => (props.text ?? '').split('\n'));
  const set = (on: boolean) => {
    open.set(on);
    if (on) props.onOpen?.();
    else all.set(false);
  };
  return (
    <HoverCard
      open={open()}
      openDelay={600}
      closeDelay={200}
      placement="top"
      offset={8}
      onOpenChange={(e) => set(e.open)}
      popupClass="w-96 gap-(--space-2) rounded-(--radius-lg) bg-surface-container-highest p-(--space-3) shadow-lg"
      trigger={
        <View class="max-w-full min-w-0">
          <Chip
            label={props.label}
            icon={props.icon}
            ink={props.ink}
            size="sm"
            tone="raised"
            onPress={() => set(!open())}
            onRemove={props.onRemove}
            testID={props.testID}
          />
          <If when={props.cover}>
            {(c) => (
              <View class="mx-(--space-2) mt-(--space-1) h-0.5 rounded-(--radius-full) bg-muted" testID={`${props.testID}-cover`}>
                <View class="absolute h-0.5 rounded-(--radius-full) bg-primary" style={{ left: `${c().from * 100}%`, width: `${c().width * 100}%` }} />
              </View>
            )}
          </If>
        </View>
      }
    >
      <Text class="text-(length:--type-label-medium) leading-(--type-label-medium-line) font-medium tabular-nums text-foreground" testID="part-say">
        {props.say}
      </Text>
      <Scroll class="max-h-80 rounded-(--radius-sm) bg-surface-container-lowest" testID="part-words">
        <Text class="p-(--space-2) font-mono text-(length:--type-body-small) leading-(--type-body-small-line) text-foreground">
          {props.text === undefined ? tr('common.loading') : (all() ? lines() : lines().slice(0, LINES)).join('\n')}
        </Text>
      </Scroll>
      <If when={!all() && lines().length > LINES}>
        <Press onPress={() => all.set(true)} class="self-start rounded-(--radius-sm) px-(--space-2) active:opacity-80" testID="part-all">
          <Text class="text-(length:--type-label-medium) leading-(--type-label-medium-line) font-medium tabular-nums text-primary">
            {tr('quote.all_lines', { count: lines().length })}
          </Text>
        </Press>
      </If>
    </HoverCard>
  );
}

/** How many of a page's parts its chip names; its card says them all. */
const PARTS_NAMED = 2;
/** The circled region, what each page under it draws there, and each value's keyframes of a moment, a chip each. */
function RegionAndKeys(props: {
  quote: Moment;
  parts: PromptParts | null | undefined;
  words: (text: string | undefined) => string | undefined;
  onOpen: () => void;
  onRegion?: () => void;
  onKeys?: (index: number) => void;
}) {
  return (
    <>
      <If when={props.quote.region}>
        {(r) => (
          <PartChip
            label={`${Math.round(r().w)}×${Math.round(r().h)}`}
            icon="scan"
            say={tr('quote.say_region', { x: Math.round(r().x), y: Math.round(r().y), w: Math.round(r().w), h: Math.round(r().h) })}
            text={props.words(props.parts?.region)}
            onOpen={props.onOpen}
            onRemove={props.onRegion}
            testID="quote-region"
          />
        )}
      </If>
      {(props.quote.inPage ?? []).map((p, i) => (
        <PartChip
          label={[
            ...p.parts.slice(0, PARTS_NAMED).map(partName),
            ...(p.parts.length > PARTS_NAMED ? [`+${p.parts.length - PARTS_NAMED + (p.more ?? 0)}`] : []),
          ].join(tr('common.list_sep'))}
          icon="globe"
          say={tr('quote.say_page_parts', { name: layerName(p.element), count: p.parts.length + (p.more ?? 0) })}
          text={props.words(props.parts?.pages[i])}
          onOpen={props.onOpen}
          testID={`quote-page-${i}`}
        />
      ))}
      {(props.quote.keys ?? []).map((k, i) => (
        <PartChip
          // whose keyframes, when no chip beside it says so
          label={tr('quote.keys', {
            value: `${props.quote.layers?.some((x) => lastOf(x) === lastOf(k.keys)) ? '' : `${layerName(k.keys)} · `}${attrLabel(undefined, k.value ?? '')}`,
            count: k.at?.length ?? 0,
          })}
          icon="diamond"
          say={tr('quote.say_keys', {
            name: layerName(k.keys),
            value: attrLabel(undefined, k.value ?? ''),
            at: (k.at ?? []).map(s2).join(tr('common.list_sep')),
          })}
          text={props.words(props.parts?.keys[i])}
          onOpen={props.onOpen}
          onRemove={props.onKeys && (() => props.onKeys!(i))}
          testID={`quote-keys-${i}`}
        />
      ))}
    </>
  );
}

/** The region and the keyframes of what is being said something about, over the words of the card on the pick (its time
 * and its elements have chips and cards of their own there). */
export function PickParts(props: { quote: Moment | null; onRegion: () => void; onKeys: (index: number) => void }) {
  const w = here();
  const parts = signal<PromptParts | null | undefined>(undefined);
  const failed = signal(false);
  const load = () => {
    if (props.quote)
      void rpc('prompt_preview', { composition: props.quote.composition, quotes: [props.quote] }, w)
        .then((r) => (failed.set(false), parts.set(r.parts[0] ?? null)))
        .catch(() => failed.set(true));
  };
  return (
    <If when={props.quote && (props.quote.region || props.quote.keys?.length) ? props.quote : null}>
      {(q) => (
        <View class="flex-row flex-wrap gap-(--space-1)" testID="pick-parts">
          <RegionAndKeys
            quote={q()}
            parts={parts()}
            words={(text) => (failed() ? tr('chat.agent_reads_failed') : text)}
            onOpen={() => load()}
            onRegion={props.onRegion}
            onKeys={props.onKeys}
          />
        </View>
      )}
    </If>
  );
}

/** One quoted moment as its chips. `onChange` gets the quote without what was taken out, null when the whole went; none:
 * they are only shown. */
export function QuoteGroup(props: { quote: Moment; chat?: string; onChange?: (q: Moment | null) => void }) {
  const w = here();
  const parts = signal<PromptParts | null | undefined>(undefined);
  const open = signal(false);
  const failed = signal(false);
  let asked = 0;
  const load = (quote = props.quote) => {
    const mine = ++asked;
    rpc('prompt_preview', { ...(props.chat ? { chat: props.chat } : {}), quotes: [quote] }, w)
      .then((r) => mine === asked && (failed.set(false), parts.set(r.parts[0] ?? null)))
      .catch(() => mine === asked && failed.set(true));
  };
  load();
  // what is left is asked about at once; a card opened later asks again, as an edit since may have changed it
  const change = (next: Moment | null) => {
    if (next) load(next);
    props.onChange!(next);
  };
  const words = (text: string | undefined) => (failed() ? tr('chat.agent_reads_failed') : text);
  const els = computed<PromptElement[]>(() => parts()?.elements ?? []);
  const ids = computed(() => [...els().map((e) => e.id), ...(parts()?.more ?? [])]);
  const shown = computed(() => (open() ? els() : els().slice(0, SHOWN)));
  const hidden = computed(() => ids().length - shown().length);
  const drop = (part: Parameters<typeof without>[1]) => props.onChange && (() => change(without(props.quote, part, ids())));
  // nodes picked in the graph view: the element's chip says which of them the quote is about
  const nodesIn = (id: string) => (props.quote.nodes ?? []).filter((n) => lastOf(n.slice(0, n.lastIndexOf('/'))) === lastOf(id));
  const when = () => span(props.quote.t, props.quote.to) ?? '';
  const sayOf = (e: PromptElement) =>
    e.inRange && e.own
      ? tr('quote.say_element_part', { name: layerName(e.id), part: stretch(e.inRange), own: stretch(e.own) })
      : tr('quote.say_element', { name: layerName(e.id), at: stretch(e) });
  return (
    <View class="max-w-full flex-row flex-wrap items-start gap-(--space-1) rounded-(--radius) bg-surface-container-high p-(--space-1)" testID="quote-group">
      <PartChip
        label={`${props.quote.composition} · ${when()}`}
        icon="clock"
        say={
          props.quote.to === undefined
            ? tr('quote.say_moment', { name: props.quote.composition, at: s2(props.quote.t) })
            : tr('quote.say_stretch', { name: props.quote.composition, at: stretch({ start: props.quote.t, end: props.quote.to }) })
        }
        text={words(parts()?.time)}
        onOpen={() => load()}
        onRemove={props.onChange && (() => change(null))}
        testID="quote-time"
      />
      <Each of={shown()} key={(e) => e.id}>
        {(e) => (
          <PartChip
            label={nodesIn(e().id).length ? nodeWords(nodesIn(e().id)) : layerName(e().id)}
            icon={elementLook(e().id, props.quote.composition).icon}
            ink={LOOK[elementLook(e().id, props.quote.composition).label].ink}
            say={sayOf(e())}
            text={words(e().text)}
            cover={coverOf(props.quote, e().inRange)}
            onOpen={() => load()}
            // the last one stays: a moment with none named means everything on screen, more than was taken out
            onRemove={ids().length > 1 ? drop({ kind: 'element', id: e().id }) : undefined}
            testID={`quote-element-${e().id}`}
          />
        )}
      </Each>
      <If when={hidden() > 0}>
        <PartChip
          label={`+${hidden()}`}
          icon="layers"
          say={tr('quote.say_more', { count: hidden() })}
          text={words(ids().slice(shown().length).join('\n'))}
          onOpen={() => open.set(true)}
          testID="quote-more"
        />
      </If>
      <RegionAndKeys
        quote={props.quote}
        parts={parts()}
        words={words}
        onOpen={() => load()}
        onRegion={props.onChange && drop({ kind: 'region' })}
        onKeys={props.onChange && ((index) => change(without(props.quote, { kind: 'keys', index }, ids())))}
      />
    </View>
  );
}

/** A moment keeps its group while parts are taken out of it: the same id for what is left of it. */
const ids = new WeakMap<Moment, number>();
let last = 0;
const idOf = (q: Moment) => ids.get(q) ?? (ids.set(q, ++last), last);

/** The moments waiting in the composer, a group each, over the words. */
export function DraftMoments(props: { chat?: string }) {
  const moments = computed(() => draftQuotes().filter((q): q is Moment => q.kind === 'moment'));
  return (
    <Each of={moments()} key={idOf}>
      {(q) => (
        <QuoteGroup
          quote={q()}
          chat={props.chat}
          onChange={(next) => {
            const old = q();
            if (next) ids.set(next, idOf(old));
            draftQuotes.update((all) => all.flatMap((x) => (x !== old ? [x] : next ? [next] : [])));
          }}
        />
      )}
    </Each>
  );
}

/** What goes with every message by itself: the composition in front as it is now, and what there is to pick from. */
export function AlsoChip(props: { composition?: string; quotes: Quote[]; refs: Ref[] }): JSX.Element {
  const w = here();
  const text = signal<string | undefined>(undefined);
  const load = () =>
    void rpc('prompt_preview', { ...(props.composition ? { composition: props.composition } : {}), quotes: props.quotes, refs: props.refs }, w)
      .then((r) => text.set(r.also))
      .catch(() => text.set(tr('chat.agent_reads_failed')));
  return <PartChip label={tr('quote.also')} icon="eye" say={tr('quote.say_also')} text={text()} onOpen={() => load()} testID="quote-also" />;
}

/** Under the notes 交给内置 Agent put in the composer, which read as sent until this says they are not. */
export function DraftUnsent() {
  return (
    <If when={draftQuotes().some((q) => q.kind === 'note')}>
      <Text class="px-(--space-2) pt-(--space-2) text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground" testID="draft-unsent">
        {tr('feedback.in_composer')}
      </Text>
    </If>
  );
}
