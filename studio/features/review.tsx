// Reviewing what an agent did, element by element, as a code review keeps or takes back each hunk. Under each reply
// that changed the project, one line opens its change in compare mode (features/compare.tsx), which lists the
// reply's edits one by one (compare-edits.tsx) and the elements they touched; a person keeps one (接受), takes it back
// alone (回滚: everything else the reply did stays), or takes it back and says why (退回并说明): the reason becomes a bad
// note on the element and goes to the agent, which tries again. Nothing here edits: the agent edits, a person judges.
import type { ComparisonSource } from '../../core/history.ts';
import { resetGrid } from './version-grid';
import { DEFAULT_ICON } from '../ui/labels';
import { compositionIcon, elementLook } from './labels';
import { computed, effect, Storage, Text, untracked, View } from 'nsh';
import { Button as Press } from 'nsh/base';
import { IconButton, SplitButton } from '../ui/button';
import { Chip } from '../ui/chip';
import { Icon, type IconName } from '../ui/icon';
import { base, rpc, type Batch, type Changes, type FeedbackLink, type Message, type Turn, type Unit } from '../api';
import {
  active,
  activeTab,
  composition as current,
  launching,
  loadVersions,
  openTab,
  playhead,
  playing,
  refresh,
  reviseProject,
  tabs,
  tell,
  timeline,
  versions,
} from '../store';
import { noteFocused, seek } from './feedback';
import { isOpen, openSide, PREVIEW } from '../panels';
import { phone } from './phone-mode';
import { t as tr } from 'nsh/i18n';
import { bind, here, onScope, scoped, scopedComputed, scopeEffect } from '../scope';

// ---- what a change did, loaded once per from..to and again after every decision
export const changes = scoped<Record<string, Changes>>({});
export const keyOf = (from: string, to: string) => `${from}..${to}`;
export async function loadChanges(from: string, to: string) {
  const w = here();
  const c = await rpc('changes', { from, to, plays: true }, w).catch(() => null);
  if (c) w.run(() => changes.set({ ...changes(), [keyOf(from, to)]: c }));
  return c;
}

export const KIND_ICON: Record<Exclude<Unit['kind'], 'layer'>, IconName> = {
  composition: DEFAULT_ICON,
  asset: 'shapes',
  file: 'sticky-note',
};
/** A unit's icon: an element's own (labels.ts elementLook), a composition's or nested composition's own
 * (core/labels.ts), else its kind's. Its colour stays its
 * change's (added, removed, changed): what happened to it matters more there than which one it is. */
export function unitIcon(u: Unit): IconName {
  if (u.kind === 'layer') return elementLook(u.layer!, u.composition).icon;
  if (u.kind === 'composition') return compositionIcon(u.composition);
  return KIND_ICON[u.kind];
}
export function unitName(u: Unit) {
  if (u.kind === 'layer') return u.layer!;
  if (u.kind === 'composition') return tr('review.composition', { name: u.composition! });
  if (u.kind === 'asset') return u.asset!;
  return u.file.replace(/^.*\//, '');
}
/** A field by its own name: /scenes/a/layers/b/props/fontSize → props.fontSize; a code layer's value by the name its
 * page reads it by (props/param:speed → speed). */
export function leaf(path: string) {
  const parts = path.split('/').filter(Boolean);
  const i = parts.findIndex((x) => ['props', 'anim', 'meta', 'motion', 'preview', 'camera'].includes(x));
  return i < 0
    ? (parts.at(-1) ?? '/')
    : parts
        .slice(i)
        .join('.')
        .replace(/^props\.param:/, '');
}
/** What it did, in a few words: 新增 / 删除 / 改了 3 处 (props.fontSize). */
export function unitWhat(u: Unit) {
  if (u.status === 'added') return tr('review.added');
  if (u.status === 'removed') return tr('review.removed');
  if (u.was) return tr('review.moved', { from: u.was.scene, to: u.scene! });
  const names = u.fields.map((f) => leaf(f.path));
  return names.length > 2
    ? tr('review.changed_more', { names: names.slice(0, 2).join(tr('common.list_sep')), n: names.length })
    : tr('review.changed', { names: names.join(tr('common.list_sep')) });
}
/** Where it stands: kept, taken back, changed again since, or waiting for a look. */
export function unitState(u: Unit): { label: string; tone: 'good' | 'bad' | 'neutral' | 'primary'; icon: IconName } | null {
  if (u.decision === 'rolled_back' || u.now === 'before')
    return { label: u.note ? tr('review.sent_back') : tr('review.rolled_back'), tone: 'bad', icon: 'undo-2' };
  if (u.decision === 'accepted') return { label: tr('review.accepted'), tone: 'good', icon: 'check' };
  if (u.now === 'moved') return { label: tr('review.changed_since'), tone: 'neutral', icon: 'clock' };
  return null;
}
/** An element still waiting for a look: no one kept it or took it back. */
export const pending = (u: Unit) => !u.decision && u.now === 'after';

// ---- compare mode: a change before and after, on the composition (or asset) an element is in
export type CompareTarget = {
  grid?: import('../api').CompareView['grid'];
  from: string;
  to: string;
  title: string;
  unit?: Unit;
  composition?: string;
  asset?: string;
  /** Opened from a reply's frames in the chat: they are drawn there, and 反馈与历史 does not come up. */
  chat?: boolean;
  /** The tab in front's own composition or element as it is now against version `from` (history-popover's diff): it
   * stays on the tab in front, a layer's tab too. With `element`, that element is looked at once the change has loaded. */
  against?: boolean;
  element?: string;
  /** The turn it is a step of: its edits are listed in the tab column, one opened at a time (compare-edits.tsx). */
  turn?: Turn;
};
/** The element compare mode looks at (solo it, or see it in the whole frame). */
export const focused = scoped<string | null>(null);
/** Compare mode looks at the whole step while no element is pressed in its list: every element it changed at once,
 * the before side the whole old version (unchanged parts too, at its own length) and the after side the whole new one.
 * An element pressed, it looks at that one; pressed again, back to the whole. */
export const whole = scopedComputed(() => !focused());
/** Where a step's changes lie on each side: from the first changed stretch's start to the last one's end. */
export function changedSpan(units: Unit[], side: 'before' | 'after') {
  const places = units.map((u) => u[side]).filter((p): p is NonNullable<Unit['before']> => !!p);
  if (!places.length) return null;
  return { from: Math.min(...places.map((p) => p.start)), to: Math.max(...places.map((p) => p.end)) };
}
/** Where to stop on a whole step: where its first change has landed (a scene's first frame is often still blank),
 * else where its changes start on either side. */
export function stepMoment(units: Unit[]) {
  const landed = units.flatMap((u) => (u.at !== undefined ? [u.at] : []));
  if (landed.length) return Math.min(...landed);
  const a = changedSpan(units, 'after'),
    b = changedSpan(units, 'before');
  const from = Math.min(a?.from ?? Infinity, b?.from ?? Infinity);
  return Number.isFinite(from) ? from : 0;
}
/** Where to stop on an element: landed; moved in time, at a moment that tells the two apart: between one side's
 * landing and the other's entrance when they don't overlap, else halfway between the two entrances (where it has
 * landed when both come in at once). */
export function momentOf(u: Unit) {
  const b = u.before,
    a = u.after;
  if ((u.change === 'retimed' || u.change === 'both') && a && b) {
    // never inside the transition into the element's composition: there the frame is still the shot going out
    const clear = (t: number) => Math.min(Math.max(t, a.clear ?? 0, b.clear ?? 0), Math.max(a.at, b.at));
    if (a.enter > b.at) return clear((b.at + a.enter) / 2);
    if (b.enter > a.at) return clear((a.at + b.enter) / 2);
    // the same entrance on both (a transition, a duration): where it has landed, past the start they share
    if (Math.abs(a.enter - b.enter) < 0.001) return u.at ?? a.at;
    return clear((a.enter + b.enter) / 2);
  }
  return u.at ?? 0;
}
/** Whether an element looked at in 反馈与历史 (no preview on screen) plays its own stretch over and over, from where it
 * starts coming in to a moment after it has landed: on by default, remembered. */
export const looping = scoped(true);
onScope((w) => void Storage.getItem('moga.compare-loop').then((v) => v === 'off' && looping.of(w).set(false)));
export function setLooping(on: boolean) {
  looping.set(on);
  void Storage.setItem('moga.compare-loop', on ? 'on' : 'off');
}
/** A moment held after the element has landed, so the settled frame is seen before the loop starts again. */
const HOLD = 0.6;
const LOOP_MIN = 1.2;
const LOOP_MAX = 4;
/** The stretch an element loops over: from the earlier entrance of the two sides (a keyframe change from its first key)
 * to a moment past the later landing, at least LOOP_MIN and at most LOOP_MAX long. */
export function loopOf(u: Unit): { from: number; to: number } | null {
  const ps = [u.before, u.after].filter((p): p is NonNullable<Unit['before']> => !!p);
  if (!ps.length) return null;
  const from = Math.max(0, Math.min(...ps.map((p) => p.enter)));
  const to = Math.min(Math.max(Math.max(...ps.map((p) => p.at)) + HOLD, from + LOOP_MIN), from + LOOP_MAX);
  return { from, to };
}
/** The frames are drawn in 反馈与历史 itself (no preview on screen): there an element looked at plays its stretch. */
const inPanel = () => !isOpen(PREVIEW);
/** Goes to an element: playing its stretch over and over when it is looked at in 反馈与历史, else stopped at the moment it
 * has come in. */
function land(u: Unit) {
  const l = inPanel() && looping() ? loopOf(u) : null;
  playing.set(false);
  playhead.set(l ? l.from : momentOf(u));
  if (l) playing.set(true);
}
/** A comparison lives on the first composition's tab. Its sources stay in the order the agent gave them. */
export function openComparison(sources: ComparisonSource[], t = 0) {
  if (sources.length < 2 || sources.length > 4) return;
  const grid = sources.map(({ composition, version, title }) => ({
    composition,
    id: version,
    title: [title, composition, version === 'now' ? tr('history.now') : version].filter(Boolean).join(' · '),
  }));
  resetGrid();
  openCompare({ grid, from: grid[0]!.id, to: grid.at(-1)!.id, composition: grid[0]!.composition, title: tr('tool.diff') });
  seek(t);
}

/** Opens a change before and after in the preview, on one element when given: at the moment it has come in. */
export function openCompare(c: CompareTarget) {
  const u = c.unit;
  // an asset, the taste or a translation is seen in the composition open now (alone too, for an asset)
  const composition = c.composition ?? u?.composition ?? (current() || undefined);
  const asset = c.asset ?? u?.asset;
  const on = composition ?? asset ?? '';
  const view = { grid: c.grid, from: c.from, to: c.to, title: c.title, composition, asset, chat: c.chat, turn: c.turn, against: c.against };
  // compare is a mode of the tab that shows what changed: the tab in front when it shows it (or for `against`, whatever
  // it is: a layer's tab too), else that composition's or asset's own tab, opened or brought to the front
  const t = activeTab();
  const fits = c.against || (t && (composition ? t.kind === 'composition' && t.name === composition : t.kind === 'asset' && t.name === asset));
  if (!fits) {
    if (!on) return;
    openTab(composition ? { kind: 'composition', name: composition } : { kind: 'asset', name: asset! });
  }
  // one compare at a time: any other tab in compare mode goes back to itself
  const i = active();
  tabs.set(tabs().map((x, k) => (k === i ? { ...x, compare: view } : x.compare ? { ...x, compare: undefined } : x)));
  // the compare is drawn in the preview: it comes up if it is not on screen (a phone's history section draws it
  // itself), after this (openCompare can run in an effect, and the panel's first render must not be read untracked or
  // in that effect)
  if (!c.chat) queueMicrotask(bind(() => openSide(phone() ? 'history' : PREVIEW)));
  // an element given: that one, before and after; a whole step (from the history, or a batch): all of it at once
  focused.set(u?.id ?? null);
  if (u?.at !== undefined) land(u);
  if (c.grid) return playing.set(false);
  if (u) return;
  const ready = changes()[keyOf(c.from, c.to)];
  const load = ready ? Promise.resolve(ready) : loadChanges(c.from, c.to);
  const w = here();
  // the whole step: stop where its first change has landed
  void load.then((all) =>
    w.run(() => {
      if (activeTab()?.compare !== view || !whole() || focused()) return;
      const landed = (all?.units ?? []).filter(
        (x) => (!composition || x.composition === composition) && (!c.element || x.layer === c.element || x.scene === c.element),
      );
      // a step that changed one element is that element: looked at (and tuned) straight away
      if (landed.length === 1 && landed[0]!.at !== undefined) {
        focused.set(landed[0]!.id);
        return land(landed[0]!);
      }
      playing.set(false);
      playhead.set(stepMoment(landed));
    }),
  );
}

// ---- what agents changed that no one has looked at yet, batch by batch (a reply here, or an agent outside over MCP or
// the CLI), newest first: the stack over the preview, and the queue compare mode walks through
export const batches = scoped<Batch[]>([]);
/** The first answer about what waits has come (until then, an empty list says nothing). */
export const pendingLoaded = scoped(false);
export async function loadPending() {
  const w = here();
  const b = await rpc('pending_changes', {}, w).catch(() => null);
  if (b)
    w.run(() => {
      batches.set(b);
      pendingLoaded.set(true);
    });
}
const CLIENTS: Record<string, string> = {
  'claude-code': 'Claude Code',
  'claude-ai': 'Claude',
  cursor: 'Cursor',
  'cursor-vscode': 'Cursor',
  codex: 'Codex',
  'codex-mcp-client': 'Codex',
  windsurf: 'Windsurf',
  zed: 'Zed',
  moga: 'MOGA',
  'moga-studio': 'MOGA',
};
/** Who made a batch, in words: an agent in a conversation here, one on the command line, or a program over MCP. */
export function sourceOf(b: Pick<Batch, 'by' | 'client' | 'surface'>) {
  if (b.by) return tr('review.source_chat');
  if (b.surface === 'cli') return tr('review.source_cli');
  return `${b.client ? (CLIENTS[b.client] ?? b.client) : tr('review.source_outside')} · MCP`;
}
/** Every element still waiting, in the order to look at them: newest batch first, each batch's elements in order. */
export const queue = scopedComputed(() => batches().flatMap((b) => b.pending.map((u) => ({ b, u }))));

async function after(from: string, to: string) {
  reviseProject();
  await Promise.all([loadChanges(from, to), refresh(), loadVersions(), loadPending()]);
}
export async function accept(from: string, to: string, units: Unit[]) {
  const w = here();
  const r = await rpc('review_change', { from, to, units: units.map((u) => u.id), decision: 'accept' }, w);
  await w.run(() => Promise.all([loadChanges(from, to), loadPending(), ...(r.answered?.length ? [refresh()] : [])]));
  // keeping the change is not the feedback done: it can be part of the way. Say which feedback now waits for a mark;
  // not over the start screen, though: the changes kept by themselves as a project opens are the project's behind it,
  // and the notice would sit on the start screen's own buttons (打开副本) and take their press
  const kept = units.flatMap((u) => u.feedback ?? []).filter((f, k, all) => r.answered?.includes(f.id) && all.findIndex((x) => x.id === f.id) === k);
  if (kept.length && !w.run(launching)) w.run(() => tell(tr('review.toast_answered', { text: kept.map((f) => clip(f.text)).join(tr('common.list_sep')) })));
}
/** The person says a piece of feedback is done: the last change kept for it is archived as its fix. */
export async function resolveFeedback(from: string, to: string, f: FeedbackLink) {
  const w = here();
  if (!f.composition) return;
  await rpc('review_note', { composition: f.composition, id: f.id, verdict: 'accepted' }, w);
  await w.run(() => Promise.all([loadChanges(from, to), loadPending(), refresh()]));
  w.run(() => tell(tr('review.toast_resolved', { text: clip(f.text) })));
}

// ---- which feedback a change answers: the agent names it on the change; once the change is kept, the person marks it resolved
/** Feedback in a few words, for a chip. */
export const clip = (text: string, n = 18) => (text.length > n ? `${text.slice(0, n).trimEnd()}…` : text);
/** Takes the timeline to a piece of feedback and lights its row. */
export function showFeedback(f: FeedbackLink) {
  const n = timeline()?.notes.find((x) => x.id === f.id);
  if (n) seek(n.t);
  noteFocused.set(f.id);
}
/**
 * Under an element: the feedback its change was made for, 针对「…」. Once the element is kept, each piece of feedback
 * offers 标记已解决, as a kept change can be only part of a fix; 已解决「…」 once the person said so.
 */
export function ForFeedback(props: { u: Unit; from: string; to: string }) {
  return (
    <>
      {(props.u.feedback ?? []).map((f) => (
        <>
          <Chip
            size="sm"
            icon={f.status === 'resolved' ? 'check' : 'message-square'}
            tone={f.status === 'resolved' ? 'good' : 'raised'}
            label={tr(f.status === 'resolved' ? 'review.for_feedback_done' : 'review.for_feedback', { text: clip(f.text) })}
            onPress={() => showFeedback(f)}
            testID={`for-${props.u.id}-${f.id}`}
          />
          {f.status !== 'resolved' && props.u.decision === 'accepted' && f.composition ? (
            <Chip
              size="sm"
              icon="check"
              tone="primary"
              label={tr('review.mark_resolved')}
              onPress={() => void resolveFeedback(props.from, props.to, f)}
              testID={`resolve-${props.u.id}-${f.id}`}
            />
          ) : null}
        </>
      ))}
    </>
  );
}
/** Takes elements of a change back (each field it touched to its value before it, as a version of its own). A field a
 * later edit changed again is left as it is, unless `force`; the notice says how many were. */
export async function rollback(from: string, to: string, units: Unit[], o: { force?: boolean } = {}) {
  const w = here();
  const r = await rpc('review_change', { from, to, units: units.map((u) => u.id), decision: 'rollback', force: !!o.force }, w);
  await w.run(() => after(from, to));
  const names = units.map(unitName).join(tr('common.list_sep'));
  const kept = r.conflicts.length;
  w.run(() => tell(kept ? tr('review.toast_rolled_back_kept', { names, n: kept }) : tr('review.toast_rolled_back', { names })));
}

// ---- every change of the agent's is kept by itself (it still shows, and can still be taken back): agents outside too,
// as soon as their batches are known (a reply here is kept when it finishes, in its own card)
const outsideAsked = new Set<string>();
scopeEffect(() => {
  const project = untracked(base);
  for (const b of batches()) {
    const key = (u: Unit) => `${project}/${b.to}/${u.id}`;
    const sure = b.by ? [] : b.pending.filter((u) => !outsideAsked.has(key(u)));
    for (const u of sure) outsideAsked.add(key(u));
    if (sure.length) void accept(b.from, b.to, sure);
  }
});

/** Agree or not, for one element under a reply: kept, or taken back at once. */
export function Verdict(props: { from: string; to: string; u: Unit }) {
  const id = (what: string) => `${what}-${props.u.id}`;
  const agree = () => void accept(props.from, props.to, [props.u]);
  const disagree = () => void rollback(props.from, props.to, [props.u]);
  // agreed can still be taken back (an auto-agreed one above all); taken back is done
  const canAgree = () => pending(props.u);
  const canDisagree = () => props.u.now !== 'before';
  return (
    // waiting: keep it or not, one green and red pair; kept already, only a quiet way to take it back
    <If
      when={canAgree()}
      else={
        <If when={canDisagree()}>
          <IconButton icon="x" label={tr('review.disagree_to', { name: unitName(props.u) })} size="sm" onPress={disagree} testID={id('reject')} />
        </If>
      }
    >
      <SplitButton
        items={[
          { icon: 'check', label: tr('review.agree_to', { name: unitName(props.u) }), tone: 'good', onPress: agree, testID: id('accept') },
          ...(canDisagree()
            ? [
                {
                  icon: 'x' as const,
                  label: tr('review.disagree_to', { name: unitName(props.u) }),
                  tone: 'bad' as const,
                  onPress: disagree,
                  testID: id('reject'),
                },
              ]
            : []),
        ]}
      />
    </If>
  );
}

/** The last change a reply made: its id, or null when it changed nothing. */
export const lastOf = (m: Message) => versions().find((c) => c.author.by?.message === m.id)?.id ?? null;
/** The elements a reply's change touched, once its change list (TurnChanges) has loaded them; none before. */
export function unitsOf(m: Message): Unit[] {
  const to = lastOf(m);
  return m.checkpoint && to ? (changes()[keyOf(m.checkpoint, to)]?.units ?? []) : [];
}

/** Under a reply that changed the project: one line, how many elements it changed, that opens the turn in the compare
 * tab, where its edits are listed one by one in the tab column (compare-edits.tsx) and each element is kept or taken
 * back. Its changes are kept as soon as they are known (agents' edits are kept by themselves). `compare` opens the
 * whole change somewhere else than the preview (the reply's own frames in the chat). */
export function TurnChanges(props: { m: Message; compare?: () => void }) {
  const m = props.m;
  const to = computed(() => lastOf(m));
  effect(() => {
    const t = to();
    if (m.checkpoint && t && !changes()[keyOf(m.checkpoint, t)]) void loadChanges(m.checkpoint, t);
  });
  const c = computed(() => (m.checkpoint && to() ? changes()[keyOf(m.checkpoint, to()!)] : undefined));
  const units = computed(() => c()?.units ?? []);
  const waiting = computed(() => units().filter(pending));
  // a finished reply's changes are kept as soon as they are known (each once: the list of what waits is read again
  // only after the answer)
  const asked = new Set<string>();
  effect(() => {
    const sure = m.status === 'done' ? waiting().filter((u) => !asked.has(u.id)) : [];
    for (const u of sure) asked.add(u.id);
    if (sure.length) void accept(m.checkpoint!, to()!, sure);
  });
  const title = `${
    m.text
      .replace(/<[^>]*>/g, '')
      .replace(/[（(][^）)]*[）)]/g, '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 16) || tr('review.agent_changes')
  }${m.text.length > 16 ? '…' : ''}`;
  const open = () => {
    const turn: Turn = { from: m.checkpoint!, to: to()!, title };
    if (props.compare) props.compare();
    else openCompare({ ...turn, turn });
  };
  return (
    <If when={units().length}>
      <Press
        onPress={open}
        accessibilityLabel={tr('review.compare')}
        class="flex-row items-center gap-(--space-2) self-start rounded-(--radius-sm) py-(--space-1) pr-(--space-3) hover:bg-surface-container"
        testID={`turn-changes-${m.id}`}
      >
        <View class="w-(--space-5) items-center justify-center">
          <Icon name="git-compare" size={16} tone="primary" />
        </View>
        <Text
          class="tabular-nums text-(length:--type-label-medium) leading-(--type-label-medium-line) font-medium text-primary"
          testID={`compare-turn-${m.id}`}
        >
          {tr('review.n_changed', { n: units().length })}
        </Text>
      </Press>
    </If>
  );
}
