// Reviewing what an agent did, element by element, as a code review keeps or takes back each hunk. Under each reply
// that changed the project, a card lists the elements it touched (a layer, a scene, an asset…) with what it did to
// each; a person keeps one (接受), takes it back alone (回滚: everything else the reply did stays), or takes it back
// and says why (退回并说明): the reason becomes a bad note on the element and goes to the agent, which tries again.
// Pressing an element opens it before and after in the preview (features/compare.tsx). Nothing here edits: the agent
// edits, a person judges.
import { iconOfComposition } from '../ui/labels';
import { compositionIcon } from './labels';
import { computed, effect, signal, Storage, Text, View } from 'nsh';
import { Picker } from '../ui/select';
import { Button as Press } from 'nsh/base';
import { Button, IconButton, SplitButton } from '../ui/button';
import { Chip } from '../ui/chip';
import { TextField } from '../ui/field';
import { Icon, type IconName, type Tone } from '../ui/icon';
import { ListCard, ListRow } from '../ui/list';
import { BasisRow } from './basis';
import { op, type Batch, type Changes, type Confidence, type FeedbackLink, type Message, type Unit } from '../api';
import {
  active,
  autoAccept,
  closeTab,
  composition as current,
  error,
  loadVersions,
  mention,
  openTab,
  playhead,
  playing,
  refresh,
  revision,
  send,
  setAutoAccept,
  standsAlone,
  type Threshold,
  tabs,
  tell,
  timeline,
  versions,
} from '../store';
import { noteFocused, seek } from './feedback';
import { isOpen, openSide, PREVIEW } from '../panels';
import { t as tr } from 'nsh/i18n';
import { bind, here, onScope, scoped, scopedComputed, scopeEffect } from '../scope';

// ---- what a change did, loaded once per from..to and again after every decision
export const changes = scoped<Record<string, Changes>>({});
const keyOf = (from: string, to: string) => `${from}..${to}`;
export async function loadChanges(from: string, to: string) {
  const w = here();
  const c = await op<Changes>('changes', { from, to }).catch(() => null);
  if (c) w.run(() => changes.set({ ...changes(), [keyOf(from, to)]: c }));
  return c;
}

export const KIND_ICON: Record<Unit['kind'], IconName> = { layer: 'layers', scene: 'film', composition: 'clapperboard', asset: 'shapes', file: 'sticky-note' };
/** A unit's icon: a composition's or nested composition's own (core/labels.ts), else its kind's. Its colour stays its
 * change's (added, removed, changed): what happened to it matters more there than which one it is. */
export function unitIcon(u: Unit): IconName {
  if (u.kind === 'composition') return compositionIcon(u.composition);
  if (u.kind === 'scene') {
    const s = timeline()?.scenes.find((x) => x.id === u.scene);
    if (s) return iconOfComposition(s.icon);
  }
  return KIND_ICON[u.kind];
}
export function unitName(u: Unit) {
  if (u.kind === 'layer') return u.layer!;
  if (u.kind === 'scene') return tr('review.scene', { name: u.scene });
  if (u.kind === 'composition') return tr('review.composition', { name: u.composition });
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
  if (u.was) return tr('review.moved', { from: u.was.scene, to: u.scene });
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

// ---- the compare tab: a change before and after, on the composition (or asset) an element is in
export type CompareTarget = {
  from: string;
  to: string;
  title: string;
  unit?: Unit;
  composition?: string;
  asset?: string;
  /** Going through what waits: the compare tab in front gives way to this one, so tabs do not pile up. */
  instead?: boolean;
};
/** The element the compare tab looks at (solo it, or see it in the whole frame). */
export const focused = scoped<string | null>(null);
/** The compare tab looks at the whole step while no element is pressed in its list: every element it changed at once,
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
/** Opens a change before and after in the preview, on one element when given: at the moment it has come in. */
export function openCompare(c: CompareTarget) {
  const u = c.unit;
  // an asset, the taste or a translation is seen in the composition open now (alone too, for an asset)
  const composition = c.composition ?? u?.composition ?? (current() || undefined);
  const asset = c.asset ?? u?.asset;
  const on = composition ?? asset ?? '';
  const was = active();
  const replace = c.instead && tabs()[was]?.kind === 'compare' && tabs()[was]!.name !== `${c.from}..${c.to}:${on}`;
  openTab({ kind: 'compare', name: `${c.from}..${c.to}:${on}`, compare: { from: c.from, to: c.to, title: c.title, composition, asset } });
  // how the two are looked at, and the verdicts, are in the 反馈与历史 panel: it comes up beside the preview, after
  // this (openCompare can run in an effect, and the panel's first render must not be read untracked or in that effect)
  queueMicrotask(bind(() => openSide('history')));
  if (replace) closeTab(was);
  // an element given: that one, before and after; a whole step (from the history, or a batch): all of it at once
  focused.set(u?.id ?? null);
  rejecting.set(false);
  if (u?.at !== undefined) land(u);
  if (u) return;
  const ready = changes()[keyOf(c.from, c.to)];
  const load = ready ? Promise.resolve(ready) : loadChanges(c.from, c.to);
  const w = here();
  // the whole step: stop where its first change has landed
  void load.then((all) =>
    w.run(() => {
      if (!whole() || focused()) return;
      const landed = (all?.units ?? []).filter((x) => !composition || x.composition === composition);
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

/** An error's own words, out of the server's JSON when it came wrapped in it. */
const why = (e: string) => {
  try {
    return (JSON.parse(e) as { error?: string }).error ?? e;
  } catch {
    return e;
  }
};

// ---- what agents changed that no one has looked at yet, batch by batch (a reply here, or an agent outside over MCP or
// the CLI), newest first: the stack over the preview, and the queue the compare tab walks through
export const batches = scoped<Batch[]>([]);
/** The first answer about what waits has come (until then, an empty list says nothing). */
export const pendingLoaded = scoped(false);
export async function loadPending() {
  const w = here();
  const b = await op<Batch[]>('pending_changes', {}).catch(() => null);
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
/** The batch a stretch belongs to: the batch itself, or one of its steps opened from the history. */
const batchOf = (from: string, to: string) => batches().find((b) => (b.from === from && b.to === to) || b.commits.includes(to));
/** A changed stretch made by an agent outside MOGA's conversations: its feedback is a note it reads, not a message. */
const outside = (from: string, to: string) => !!batchOf(from, to) && !batchOf(from, to)!.by;
/** Every element still waiting, in the order to look at them: newest batch first, each batch's elements in order. */
export const queue = scopedComputed(() => batches().flatMap((b) => b.pending.map((u) => ({ b, u }))));
/** Leaves the element looked at undecided and goes to the next one waiting (round to the first after the last). */
export function skip(from: string, to: string, id: string | null) {
  const q = queue();
  const mine = batchOf(from, to);
  const k = q.findIndex((x) => x.b === mine && x.u.id === id);
  const next = q[(k + 1) % q.length];
  if (!next || (next.b.from === from && next.b.to === to && next.u.id === id)) return;
  openCompare({ from: next.b.from, to: next.b.to, title: sourceOf(next.b), unit: next.u, instead: true });
}

async function after(from: string, to: string) {
  revision.update((n) => n + 1);
  await Promise.all([loadChanges(from, to), refresh(), loadVersions(), loadPending()]);
}
export async function accept(from: string, to: string, units: Unit[]) {
  const w = here();
  const tune = units.flatMap(tunedOn);
  const r = await op<{ answered?: string[] }>('review_change', {
    from,
    to,
    units: units.map((u) => u.id),
    decision: 'accept',
    ...(tune.length ? { tune } : {}),
  });
  if (tune.length) w.run(() => tuning.set(null));
  await w.run(() => Promise.all([loadChanges(from, to), loadPending(), ...(r.answered?.length || tune.length ? [refresh()] : [])]));
  // keeping the change is not the feedback done: it can be part of the way. Say which feedback now waits for a mark
  const kept = units.flatMap((u) => u.feedback ?? []).filter((f, k, all) => r.answered?.includes(f.id) && all.findIndex((x) => x.id === f.id) === k);
  if (kept.length) w.run(() => tell(tr('review.toast_answered', { text: kept.map((f) => clip(f.text)).join(tr('common.list_sep')) })));
}
/** The person says a piece of feedback is done: the last change kept for it is archived as its fix. */
export async function resolveFeedback(from: string, to: string, f: FeedbackLink) {
  const w = here();
  await op('review_note', { composition: f.composition, id: f.id, verdict: 'accepted' });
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
/** Keeps every change still waiting, batch by batch: one press for what piled up (each can still be taken back). */
export async function acceptAll() {
  for (const b of batches().filter((x) => x.pending.length)) await accept(b.from, b.to, b.pending);
}
/** Takes back every change still waiting, batch by batch. */
export async function rollbackAll() {
  for (const b of batches().filter((x) => x.pending.length)) await rollback(b.from, b.to, b.pending);
}
export async function rollback(from: string, to: string, units: Unit[], feedback?: string) {
  const w = here();
  const r = await op<{ notes: Record<string, string> }>('review_change', {
    from,
    to,
    units: units.map((u) => u.id),
    decision: 'rollback',
    ...(feedback ? { feedback } : {}),
  });
  await w.run(() => after(from, to));
  await w.run(() => sendBack(from, to, units, r.notes, feedback));
}
async function sendBack(from: string, to: string, units: Unit[], notes: Record<string, string>, feedback?: string) {
  const w = here();
  const names = units.map(unitName).join(tr('common.list_sep'));
  if (!feedback) return tell(tr('review.toast_rolled_back', { names }));
  // an agent outside reads the project's notes (list_notes): its feedback waits there, no conversation here to send to
  if (outside(from, to)) return tell(tr('review.toast_noted_outside', { names }));
  // the reason goes to the agent with the notes it became, so it tries again from them
  for (const u of units) {
    const id = notes[u.id];
    if (id && u.composition) mention({ kind: 'note', id, composition: u.composition, label: tr('review.feedback_on', { name: unitName(u) }) });
  }
  error.set('');
  await send(tr('review.send_back_prompt', { names, feedback }));
  // the reason is kept as a note either way; say plainly when the agent did not get it
  w.run(() => {
    if (error()) tell(tr('review.toast_not_sent', { names, why: why(error()) }));
    else tell(tr('review.toast_sent', { names }));
  });
}

// ---- keeping by default, by confidence (`autoAccept`, kept in the store beside the agent's questions 'all' answers)
const outsideAsked = new Set<string>();
// it covers agents outside too: what of their batches is sure enough stands as soon as it is known (a reply here
// stands when it finishes, in its own card)
scopeEffect(() => {
  autoAccept();
  for (const b of batches()) {
    const sure = b.by ? [] : b.pending.filter((u) => standsAlone(u) && !outsideAsked.has(`${b.to}/${u.id}`));
    for (const u of sure) outsideAsked.add(`${b.to}/${u.id}`);
    if (sure.length) void accept(b.from, b.to, sure);
  }
});
/** How sure an element's change was, as a chip in the colour of it: the agent's own word for it. */
const TONE: Record<Confidence, 'good' | 'neutral' | 'bad'> = { high: 'good', medium: 'neutral', low: 'bad' };
export function ConfidenceChip(props: { c?: Confidence }) {
  return props.c ? <Chip size="sm" tone={TONE[props.c]} label={tr(`review.confidence_${props.c}`)} testID={`confidence-${props.c}`} /> : null;
}
const THRESHOLDS: { value: Threshold; icon: IconName }[] = [
  { value: 'none', icon: 'shield-check' },
  { value: 'high', icon: 'signal-high' },
  { value: 'medium', icon: 'signal-medium' },
  { value: 'all', icon: 'check-check' },
];
/** Beside the model picker: which of the agent's changes wait for 同意, by how sure it was of them. Its icon alone,
 * one for each step (a shield: each waits; signal bars: what is that sure stands; a double check: all stand), its name
 * in the tooltip and the menu. */
export function ApprovalPicker() {
  return (
    <Picker
      items={THRESHOLDS.map((x) => ({ value: x.value, icon: x.icon, title: tr(`review.auto_${x.value}`) }))}
      compact
      align="end"
      value={autoAccept()}
      onChange={(v) => setAutoAccept(v as Threshold)}
      label={tr('review.mode_label')}
      testID="approval-pick"
    />
  );
}

/** Values the person is tuning on the element looked at, by path: the after side of the compare paints them, and
 * keeping the element keeps them (the agent hears what it set and what the person set instead). */
export const tuning = scoped<{ unit: string; values: Record<string, unknown> } | null>(null);
scopeEffect(() => {
  // another element looked at: what was tuned on the last one is let go
  focused();
  tuning.set(null);
});
/** What is tuned on one element, as review_change takes it. */
const tunedOn = (u: Unit) => {
  const t = tuning();
  return t && t.unit === u.id ? Object.entries(t.values).map(([path, value]) => ({ unit: u.id, path, value })) : [];
};

/** Not agreeing with an element: its popover is open in the compare tab (a reason is optional). */
export const rejecting = scoped(false);
/** Agree or not, for one element. Not agreeing opens it before and after, with a popover for the reason. */
export function Verdict(props: { from: string; to: string; u: Unit; title: string; where?: 'card' | 'focus'; labelled?: boolean }) {
  // the same element has buttons in the reply's card and in the compare tab: each place its own ids
  const id = (what: string) => `${props.where === 'focus' ? 'focus-' : ''}${what}-${props.u.id}`;
  // a verdict stays on the element, which shows it kept: going on is the person's own press (next, ↓)
  const agree = () => void accept(props.from, props.to, [props.u]);
  const disagree = () => {
    if (props.where !== 'focus') openCompare({ from: props.from, to: props.to, title: props.title, unit: props.u });
    rejecting.set(true);
  };
  // agreed can still be taken back (an auto-agreed one above all); taken back is done
  const canAgree = () => pending(props.u);
  const canDisagree = () => props.u.now !== 'before';
  return (
    <If
      when={props.labelled}
      else={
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
      }
    >
      <View class="flex-row items-center gap-(--space-2)">
        <If when={canAgree()}>
          <Button label={tr('review.agree')} icon="check" variant="tonal" size="sm" onPress={agree} testID={id('accept')} />
        </If>
        <If when={canDisagree()}>
          <Button label={tr('review.disagree')} icon="x" variant="outlined" size="sm" onPress={disagree} testID={id('reject')} />
        </If>
      </View>
    </If>
  );
}

/** Not agreeing: take it back alone, or take it back and tell the agent why (it tries again). */
export function RejectCard(props: { from: string; to: string; u: Unit; shape?: string }) {
  const text = signal('');
  const done = () => {
    rejecting.set(false);
    text.set('');
  };
  const back = async () => {
    const t = text().trim();
    done();
    await rollback(props.from, props.to, [props.u], t || undefined);
  };
  return (
    <View
      class={`gap-(--space-3) self-stretch ${props.shape ?? 'rounded-(--radius-lg)'} bg-surface-container-high px-(--space-4) py-(--space-3)`}
      testID="reject-card"
    >
      <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) font-medium text-foreground">
        {tr('review.reject_title', { name: unitName(props.u) })}
      </Text>
      <TextField
        value={text()}
        onChange={text.set}
        onSubmit={() => void back()}
        autoFocus
        label={tr('review.why')}
        placeholder={outside(props.from, props.to) ? tr('review.why_hint_outside') : tr('review.why_hint')}
        testID="reject-reason"
      />
      <View class="flex-row items-center justify-end gap-(--space-2)">
        <Button label={tr('common.cancel')} variant="text" size="sm" onPress={done} testID="reject-cancel" />
        <Button
          label={text().trim() ? (outside(props.from, props.to) ? tr('review.roll_back_note') : tr('review.roll_back_send')) : tr('review.roll_back_only')}
          icon="undo-2"
          size="sm"
          onPress={() => void back()}
          testID="reject-send"
        />
      </View>
    </View>
  );
}

/** An element's badge: what happened to it, in the colour of that (added good, removed bad, changed neutral). */
export function badgeOf(u: Unit): { box: string; ink: Tone } {
  if (u.status === 'added') return { box: 'bg-good', ink: 'good-foreground' };
  if (u.status === 'removed') return { box: 'bg-bad', ink: 'bad-foreground' };
  return { box: 'bg-secondary-container', ink: 'on-secondary-container' };
}
/** Under an element: where it stands (kept, taken back), then the feedback its change was made for. */
export function UnitChips(props: { u: Unit; from: string; to: string }) {
  const state = () => unitState(props.u);
  return (
    <If when={state() || props.u.confidence || props.u.feedback?.length}>
      <View class="flex-row flex-wrap items-center gap-(--space-2)" testID={`unit-chips-${props.u.id}`}>
        {state() ? <Chip label={state()!.label} icon={state()!.icon} tone={state()!.tone} size="sm" /> : null}
        <ConfidenceChip c={props.u.confidence} />
        <ForFeedback u={props.u} from={props.from} to={props.to} />
      </View>
    </If>
  );
}

/** One element of a reply's change, a row of the list card: press it to see it before and after. */
function Row(props: { from: string; to: string; u: Unit; title: string; index: number; count: number }) {
  const u = props.u;
  return (
    <ListRow
      index={props.index}
      count={props.count}
      icon={unitIcon(u)}
      badge={badgeOf(u)}
      headline={unitName(u)}
      supporting={[u.scene && u.kind === 'layer' ? u.scene : '', unitWhat(u)].filter(Boolean).join(' · ')}
      chips={<UnitChips u={u} from={props.from} to={props.to} />}
      trailing={<Verdict from={props.from} to={props.to} u={u} title={props.title} />}
      onPress={() => openCompare({ from: props.from, to: props.to, title: props.title, unit: u })}
      dim={!pending(u)}
      label={tr('review.compare_unit', { name: unitName(u) })}
      testID={`unit-${u.id}`}
      pressID={`compare-${u.id}`}
    />
  );
}

/** The last change a reply made: its id, or null when it changed nothing. */
export const lastOf = (m: Message) => versions().find((c) => c.author.by?.message === m.id)?.id ?? null;
/** The elements a reply's change touched, once its change list (TurnChanges) has loaded them; none before. */
export function unitsOf(m: Message): Unit[] {
  const to = lastOf(m);
  return m.checkpoint && to ? (changes()[keyOf(m.checkpoint, to)]?.units ?? []) : [];
}

/** Under a reply that changed the project: each element it touched, to keep or take back on its own. */
export function TurnChanges(props: { m: Message }) {
  const m = props.m;
  const to = computed(() => lastOf(m));
  const open = signal(true);
  effect(() => {
    const t = to();
    if (m.checkpoint && t && !changes()[keyOf(m.checkpoint, t)]) void loadChanges(m.checkpoint, t);
  });
  const c = computed(() => (m.checkpoint && to() ? changes()[keyOf(m.checkpoint, to()!)] : undefined));
  const units = computed(() => c()?.units ?? []);
  const waiting = computed(() => units().filter(pending));
  // a finished reply's changes that are sure enough for the person's threshold stand as soon as they are known
  // (each once: the list of what waits is read again only after the answer)
  const asked = new Set<string>();
  effect(() => {
    const sure = m.status === 'done' ? waiting().filter((u) => standsAlone(u) && !asked.has(u.id)) : [];
    for (const u of sure) asked.add(u.id);
    if (sure.length) void accept(m.checkpoint!, to()!, sure);
  });
  const title = `${
    m.text
      .replace(/[（(][^）)]*[）)]/g, '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 16) || tr('review.agent_changes')
  }${m.text.length > 16 ? '…' : ''}`;
  return (
    <If when={units().length}>
      <View class="w-full gap-(--space-2)" testID={`turn-changes-${m.id}`}>
        <View class="flex-row items-center gap-(--space-2)">
          <Press
            onPress={() => open.set(!open())}
            accessibilityLabel={open() ? tr('review.collapse') : tr('review.expand')}
            class="min-w-0 flex-1 flex-row items-center gap-(--space-2) py-(--space-1)"
          >
            <Icon name={open() ? 'chevron-down' : 'chevron-right'} size={16} tone="muted-foreground" />
            <Text class="tabular-nums text-(length:--type-body-small) leading-(--type-body-small-line) font-medium text-foreground">
              {tr('review.n_changed', { n: units().length })}
            </Text>
            <Text class="min-w-0 flex-1 truncate tabular-nums text-(length:--type-label-small) leading-(--type-label-small-line) text-muted-foreground">
              {waiting().length ? tr('review.n_waiting', { n: waiting().length }) : tr('review.all_seen')}
            </Text>
          </Press>
          <Button
            label={tr('review.compare')}
            icon="git-compare"
            variant="text"
            size="sm"
            onPress={() => openCompare({ from: m.checkpoint!, to: to()!, title, unit: units()[0] })}
            testID={`compare-turn-${m.id}`}
          />
        </View>
        <If when={open()}>
          <ListCard testID={`turn-units-${m.id}`}>
            {units().map((u, k) => (
              <Row from={m.checkpoint!} to={to()!} u={u} title={title} index={k} count={units().length} />
            ))}
          </ListCard>
        </If>
        <BasisRow
          basis={c()?.basis ?? []}
          units={units()}
          nameOf={unitName}
          compare={(from, upto, t) => openCompare({ from, to: upto, title: t })}
          testID={`turn-basis-${m.id}`}
        />
      </View>
    </If>
  );
}
