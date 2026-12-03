// History: every change to what the video is made of, newest first, by the person or an agent (with the conversation
// turn that made it), as list cards: the steps of one agent's run join into one card. A row opens what changed element
// by element; one step, or one element of it, can be taken back alone while everything after it stays (a person who
// kept four steps and dislikes one takes back that one), and any version can be restored, or undone back to just before
// it. Taking back and restoring are changes of their own, so they can be undone too. A snapshot names the version.
import { LOOK } from '../ui/labels';
import { compositionIcon, compositionLabel } from './labels';
import { computed, signal, Storage, Text, View } from 'nsh';
import { Button as Press } from 'nsh/base';
import { Button, IconButton, SplitButton } from '../ui/button';
import { Chip } from '../ui/chip';
import { TextField } from '../ui/field';
import { Icon, type IconName, type Tone } from '../ui/icon';
import { op, type Commit } from '../api';
import { activeTab, asset, composition, loadVersions, restoreTo, versions } from '../store';
import { openSide } from '../panels';
import {
  accept,
  badgeOf,
  batches,
  changes,
  ConfidenceChip,
  focused,
  unitIcon,
  loadChanges,
  openCompare,
  rollback,
  sourceOf,
  unitName,
  unitState,
  Verdict,
} from './review';
import { cornersOf } from '../ui/list';
import { chipText } from './compare';
import { fieldName, Tune } from './tune';

export { fieldName };
import { t as tr } from 'nsh/i18n';
import { here, scoped, scopedComputed } from '../scope';
import { spot } from '../ui/spot';

const OPS = new Set([
  'start',
  'outside',
  'put_composition',
  'patch_composition',
  'set_props',
  'set_keyframe',
  'set_motion',
  'put_asset',
  'delete_composition',
  'delete_asset',
  'add_note',
  'resolve_note',
  'use_template',
  'promote_example',
  'put_strings',
  'accept_rule',
  'link_reference',
  'restore',
  'undo',
  'redo',
  'new_composition',
  'set_format',
  'nest_composition',
]);
/** An operation in words, in the app's language; one without words keeps its name. */
export const opName = (o: string) => (OPS.has(o) ? tr(`op.${o}`) : o);
/** What a commit did, in words: a snapshot's name, the message the author wrote, or the operation and what it touched. */
export function commitTitle(c: Commit) {
  if (c.snapshot) return c.snapshot;
  // the server words these two itself
  if (c.op === 'start' && c.message === '开始记录') return tr('history.start');
  if (c.op === 'outside' && c.message === '在 MOGA 之外改的') return tr('history.outside_change');
  if (c.message === c.op || c.message.startsWith(c.op + ' ')) return opName(c.op) + c.message.slice(c.op.length);
  return c.message;
}
const who = (c: Commit) =>
  c.op === 'outside'
    ? tr('history.outside')
    : c.author.kind === 'agent'
      ? c.author.by
        ? tr('history.agent_chat')
        : sourceOf({ by: null, client: c.author.client, surface: c.author.surface })
      : tr('history.me');
const icon = (c: Commit): IconName => (c.snapshot ? 'bookmark' : c.op === 'restore' ? 'undo-2' : c.author.kind === 'agent' ? 'bot' : 'user');
export function when(at: string) {
  const d = new Date(at);
  const hm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  return d.toDateString() === new Date().toDateString() ? hm : `${d.getMonth() + 1}/${d.getDate()} ${hm}`;
}
const fileName = (p: string) => p.replace(/^.*\//, '').replace(/\.json$/, '');
const FILE_ICON = (p: string): IconName =>
  p.startsWith('compositions/')
    ? compositionIcon(fileName(p))
    : p.startsWith('assets/')
      ? 'shapes'
      : p.startsWith('library/templates/')
        ? 'layout-template'
        : 'sticky-note';
/** A changed composition's file in its colour label. */
const fileInk = (p: string): Tone | undefined => (p.startsWith('compositions/') ? LOOK[compositionLabel(fileName(p))].ink : undefined);

const onlyHere = scoped(true);
/** The panel lists only what waits for the person (feedback still open, agent steps not looked at), not the history:
 * to tune values and keep or take back, one after another. */
export const onlyWaiting = scoped(false);
/** The step feedback is being written on (from its 写反馈): the panel's box below says so, and sends it to the agent. */
export const writingOn = scoped<{ id: string; title: string } | null>(null);
const open = scoped<string | null>(null);
/** Opens the history on one change (from a note's thread). */
export function showVersion(id: string) {
  onlyHere.set(false);
  open.set(id);
  openSide('history');
}
const naming = scoped(false);
const snapName = scoped('');
/** Which list shows (this tab's or the whole project's), for the panel's guide to put back. */
export const historyHere = () => onlyHere();
/** The panel's guide is done: the list it showed and the name it typed go back. */
export function resetHistory(here: boolean) {
  onlyHere.set(here);
  naming.set(false);
  snapName.set('');
}
const openFile = scopedComputed(() => (composition() ? `compositions/${composition()}.json` : asset() ? `assets/${asset()}.json` : null));
export const shown = scopedComputed(() => {
  const h = openFile();
  return onlyHere() && h ? versions().filter((c) => c.op === 'start' || c.changes.some((x) => x.path === h)) : versions();
});

/** The row the pointer is over: it shows its quiet action (take back this step, or this element), as the timeline's blocks do. */
const hovered = scoped<string | null>(null);
/** The element of a step being edited (step id / unit id): its values open under its row. */
const editingUnit = scoped<string | null>(null);
const leave = (key: string) => hovered() === key && hovered.set(null);
/** A step one of whose elements no one has decided on yet: an agent's, in a batch with something still waiting. */
export function waitsFor(c: Commit) {
  const b = batches().find((x) => x.pending.length && x.commits.includes(c.id));
  if (!b || !c.parent) return false;
  const own = changes()[`${c.parent}..${c.id}`];
  if (!own) {
    void loadChanges(c.parent, c.id);
    return true;
  }
  return own.units.some((u) => b.pending.some((p) => p.id === u.id));
}
/** A step's elements that wait for a decision, with the batch they wait in. */
function waitingOf(c: Commit) {
  const b = batches().find((x) => x.pending.length && x.commits.includes(c.id));
  const own = c.parent ? changes()[`${c.parent}..${c.id}`] : undefined;
  return b && own ? { b, units: b.pending.filter((p) => own.units.some((u) => u.id === p.id)) } : null;
}
/** Keeps, or takes back, all of one step's elements that wait, in one press. */
export async function decideStep(c: Commit, how: 'accept' | 'rollback') {
  const w = waitingOf(c);
  if (!w?.units.length) return;
  await (how === 'accept' ? accept(w.b.from, w.b.to, w.units) : rollback(w.b.from, w.b.to, w.units));
}
/** How many of a commit's elements wait for a decision (0 while its changes load). */
export function waitingIn(c: Commit) {
  const b = batches().find((x) => x.pending.length && x.commits.includes(c.id));
  const own = c.parent ? changes()[`${c.parent}..${c.id}`] : undefined;
  return b && own ? own.units.filter((u) => b.pending.some((p) => p.id === u.id)).length : 0;
}
/** An element no one has decided on yet and still as the agent left it. */
const waiting = (u: { decision?: string; now: string }) => !u.decision && u.now === 'after';
/** Takes back what a step did, all of it or some elements, keeping everything after it. */
const takeBack = (c: Commit, units = changes()[`${c.parent}..${c.id}`]?.units ?? []) => (units.length ? rollback(c.parent!, c.id, units) : Promise.resolve());

function Detail(props: { c: Commit }) {
  const c = props.c;
  // what the step did, element by element, in words: each opens before and after in the preview, on that element
  const key = c.parent ? `${c.parent}..${c.id}` : '';
  if (c.parent && !changes()[key]) void loadChanges(c.parent, c.id);
  const units = computed(() => changes()[key]?.units ?? []);
  const title = commitTitle(c);
  return (
    <View class="gap-(--space-3) pl-(--space-6) pr-(--space-1) pb-(--space-1)" testID={`version-detail-${c.id}`}>
      <View class="gap-(--space-1)">
        {units().map((u) => {
          const state = () => unitState(u);
          const on = () => focused() === u.id && activeTab()?.compare?.to === c.id;
          const k = `${c.id}/${u.id}`;
          return (
            <View class="gap-(--space-1)">
              <View class="flex-row items-center gap-(--space-1)" onMouseEnter={() => hovered.set(k)} onMouseLeave={() => leave(k)}>
                <Press
                  onPress={() => openCompare({ from: c.parent!, to: c.id, title, unit: u })}
                  selected={on()}
                  // the element being compared keeps its highlight while the pointer still rests on it
                  class={`min-w-0 flex-1 flex-row items-center gap-(--space-3) rounded-(--radius) px-(--space-2) py-(--space-1) ${on() ? 'bg-secondary-container' : 'hover:bg-accent'}`}
                  accessibilityLabel={tr('review.compare_unit', { name: unitName(u) })}
                  testID={`version-unit-${u.id}`}
                >
                  <View class={`h-6 w-6 items-center justify-center rounded-(--radius-full) ${badgeOf(u).box}`}>
                    <Icon name={unitIcon(u)} size={16} tone={badgeOf(u).ink} />
                  </View>
                  <Text class="flex-1 truncate tabular-nums text-(length:--type-body-small) leading-(--type-body-small-line) text-foreground">
                    {chipText(u)}
                  </Text>
                  {state() ? <Chip label={state()!.label} icon={state()!.icon} tone={state()!.tone} size="sm" /> : null}
                </Press>
                {/* waiting for a look: keep it or not, here; looked at: take it back alone */}
                <If
                  when={waiting(u)}
                  else={
                    <View class="w-20 flex-row items-center justify-end">
                      <If when={(hovered() === k || editingUnit() === k) && u.decision !== 'rolled_back' && u.now === 'after'}>
                        <IconButton
                          icon="pencil-line"
                          label={tr('review.edit')}
                          size="sm"
                          selected={editingUnit() === k}
                          onPress={() => {
                            if (editingUnit() === k) return editingUnit.set(null);
                            openCompare({ from: c.parent!, to: c.id, title, unit: u });
                            editingUnit.set(k);
                          }}
                          testID={`edit-unit-${u.id}`}
                        />
                      </If>
                      {/* taking an element back is the same ✕ everywhere (here, in the compare, in the reply's card) */}
                      <Verdict from={c.parent!} to={c.id} u={u} title={title} />
                    </View>
                  }
                >
                  <Verdict from={c.parent!} to={c.id} u={u} title={title} />
                </If>
              </View>
              {/* going on changing it: the same controls as tuning, appended as a step of the person's own */}
              <If when={editingUnit() === k}>
                <Tune u={u} edit={{ from: c.parent!, to: c.id, onDone: () => editingUnit.set(null) }} />
              </If>
            </View>
          );
        })}
      </View>
      {/* the row itself opens before and after; a step still waiting is kept or taken back element by element above, and
          only a step that is history (looked at) can be taken back whole or gone back to */}
      <View class="flex-row flex-wrap gap-(--space-2)">
        <If when={c.op !== 'start'}>
          <Button
            label={tr('history.write_feedback')}
            icon="message-square-plus"
            variant="tonal"
            size="sm"
            onPress={() => writingOn.set({ id: c.id, title })}
            testID="version-feedback"
          />
        </If>
        <If when={!waitsFor(c)}>
          {/* taken back whole already: nothing left to take back */}
          <If when={c.parent && units().some((u) => u.decision !== 'rolled_back' && u.now === 'after')}>
            <Button label={tr('history.undo_step')} icon="undo-2" variant="tonal" size="sm" onPress={() => void takeBack(c)} testID="version-undo-step" />
          </If>
          <Button
            label={tr('history.restore')}
            icon="rotate-ccw-clock"
            variant="text"
            size="sm"
            onPress={() => void restoreTo(c.id)}
            testID="version-restore"
          />
          <If when={c.parent}>
            <Button label={tr('history.before')} icon="clock" variant="text" size="sm" onPress={() => void restoreTo(c.id, true)} testID="version-before" />
          </If>
        </If>
      </View>
    </View>
  );
}

/** PROTOTYPE: which compact row shows (moga.history-row: a, b, c; anything else the row as it is). */
const rowLook = signal<string>('');
void Storage.getItem('moga.history-row').then((v) => rowLook.set(v ?? ''));
/** The elements a step changed, by name (its files while they load). */
function namesOf(c: Commit) {
  const own = c.parent ? changes()[`${c.parent}..${c.id}`] : undefined;
  const all = own ? [...new Set(own.units.map(unitName))] : c.changes.map((x) => fileName(x.path));
  return all.length > 2 ? `${all.slice(0, 2).join('、')} +${all.length - 2}` : all.join('、');
}
/** Keep or take back all of a step's waiting elements: one green and red pair, icons only. */
function StepSplit(props: { c: Commit }) {
  const n = () => waitingIn(props.c);
  return (
    <SplitButton
      items={[
        {
          icon: 'check-check',
          label: `${tr('history.accept_step')} (${n()})`,
          tone: 'good',
          onPress: () => void decideStep(props.c, 'accept'),
          testID: `accept-step-${props.c.id}`,
        },
        {
          icon: 'x',
          label: `${tr('history.reject_step')} (${n()})`,
          tone: 'bad',
          onPress: () => void decideStep(props.c, 'rollback'),
          testID: `reject-step-${props.c.id}`,
        },
      ]}
    />
  );
}
function Avatar(props: { c: Commit; size: 'sm' | 'md'; count?: number }) {
  const agent = props.c.author.kind === 'agent';
  return (
    <View class="relative">
      <View
        class={`${props.size === 'sm' ? 'h-6 w-6' : 'h-8 w-8'} items-center justify-center rounded-(--radius-full) ${agent ? 'bg-primary-container' : 'bg-secondary-container'}`}
      >
        <Icon name={icon(props.c)} size={props.size === 'sm' ? 14 : 16} tone={agent ? 'on-primary-container' : 'on-secondary-container'} />
      </View>
      {props.count ? (
        <View class="absolute -right-(--space-2) -top-(--space-2) h-4 min-w-4 items-center justify-center rounded-(--radius-full) bg-primary px-(--space-1)">
          <Text class="text-(length:--type-label-small) leading-(--type-label-small-line) font-medium tabular-nums text-primary-foreground">
            {String(props.count)}
          </Text>
        </View>
      ) : null}
    </View>
  );
}
/** PROTOTYPE rows: a, two lines with the pair always shown; b, two lines with the pair on hover; c, one line. */
function CompactRow(props: { c: Commit; latest: boolean; index: number; count: number; look: string }) {
  const c = props.c;
  const opened = () => open() === c.id;
  const waits = () => waitsFor(c);
  const undoable = () => !!c.parent && c.op !== 'start' && !waits();
  const pressOpen = () => {
    open.set(opened() ? null : c.id);
    if (!opened() || !c.parent || c.op === 'start') return;
    openCompare({ from: c.parent, to: c.id, title: commitTitle(c) });
  };
  const meta = () => [c.op !== 'start' ? namesOf(c) : '', who(c), when(c.at), props.latest ? tr('history.now') : ''].filter(Boolean).join(' · ');
  const showPair = () => waits() && (props.look !== 'b' || hovered() === c.id || opened());
  const trailing = (
    <View class="flex-row items-center gap-(--space-1)">
      <If when={showPair()}>
        <StepSplit c={c} />
      </If>
      <If when={undoable() && hovered() === c.id && !opened()}>
        <IconButton
          icon="undo-2"
          label={tr('history.undo_step')}
          size="sm"
          onPress={async () => {
            const w = here();
            if (!changes()[`${c.parent}..${c.id}`]) await loadChanges(c.parent!, c.id);
            await w.run(() => takeBack(c));
          }}
          testID={`undo-step-${c.id}`}
        />
      </If>
    </View>
  );
  return (
    <View
      class={`${cornersOf(props.index, props.count)} ${opened() ? 'bg-secondary-container' : 'bg-surface-container-highest'} py-(--space-2) pr-(--space-2)`}
      onMouseEnter={() => hovered.set(c.id)}
      onMouseLeave={() => leave(c.id)}
    >
      <View class="min-h-8 flex-row items-center gap-(--space-1)">
        <Press
          onPress={pressOpen}
          selected={opened()}
          ref={spot(props.latest ? 'version-latest' : undefined)}
          class={`min-w-0 flex-1 flex-row items-center gap-(--space-3) pl-(--space-3) pr-(--space-1)`}
          accessibilityLabel={tr('history.row', { title: commitTitle(c), who: who(c), when: when(c.at) })}
          testID={`version-${c.id}`}
        >
          <Avatar c={c} size={props.look === 'c' ? 'sm' : 'md'} count={props.look === 'a' ? undefined : waits() ? waitingIn(c) : undefined} />
          <If
            when={props.look === 'c'}
            else={
              <View class="min-w-0 flex-1">
                <View class="flex-row items-center gap-(--space-2)">
                  <Text class="min-w-0 shrink truncate text-(length:--type-body-medium) leading-(--type-body-medium-line) font-medium text-foreground">
                    {commitTitle(c)}
                  </Text>
                  <If when={props.look === 'a' && waits() && waitingIn(c)}>
                    <Chip size="sm" tone="primary" label={String(waitingIn(c))} hint={tr('history.waiting')} />
                  </If>
                </View>
                <View class="flex-row items-center gap-(--space-2)">
                  <Text class="min-w-0 shrink truncate tabular-nums text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">
                    {meta()}
                  </Text>
                  <ConfidenceChip c={c.confidence} />
                </View>
              </View>
            }
          >
            <View class="min-w-0 flex-1 flex-row items-baseline gap-(--space-2)">
              <Text class="min-w-0 shrink truncate text-(length:--type-body-medium) leading-(--type-body-medium-line) font-medium text-foreground">
                {commitTitle(c)}
              </Text>
              <Text class="min-w-0 flex-1 truncate text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">
                {c.op !== 'start' ? namesOf(c) : ''}
              </Text>
              <Text class="shrink-0 tabular-nums text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">{when(c.at)}</Text>
            </View>
          </If>
        </Press>
        {trailing}
      </View>
      <If when={opened()}>
        <View class="pt-(--space-2)">
          <Detail c={c} />
        </View>
      </If>
    </View>
  );
}

/** One step, a row of its run's list card: the badge says who, the title what, then who · when and the files. */
export function Row(props: { c: Commit; latest: boolean; index: number; count: number }) {
  return (
    <If when={['a', 'b', 'c'].includes(rowLook())} else={<FullRow {...props} />}>
      <CompactRow {...props} look={rowLook()} />
    </If>
  );
}
function FullRow(props: { c: Commit; latest: boolean; index: number; count: number }) {
  const c = props.c;
  const opened = () => open() === c.id;
  // an agent's step in a batch no one has looked at yet
  const waits = () => waitsFor(c);
  const undoable = () => !!c.parent && c.op !== 'start' && !waits();
  return (
    <View
      class={`gap-(--space-1) ${cornersOf(props.index, props.count)} ${opened() ? 'bg-secondary-container' : 'bg-surface-container-highest'} py-(--space-3) pr-(--space-3)`}
      onMouseEnter={() => hovered.set(c.id)}
      onMouseLeave={() => leave(c.id)}
    >
      <View class="flex-row items-start gap-(--space-1)">
        <Press
          onPress={() => {
            open.set(opened() ? null : c.id);
            // a step opens before and after in the preview, to look at and keep or take back there
            if (!opened() || !c.parent || c.op === 'start') return;
            openCompare({ from: c.parent, to: c.id, title: commitTitle(c) });
          }}
          selected={opened()}
          // the guide points at the newest step
          ref={spot(props.latest ? 'version-latest' : undefined)}
          class="min-w-0 flex-1 flex-row items-start gap-(--space-4) py-(--space-1) pl-(--space-4) pr-(--space-2)"
          accessibilityLabel={tr('history.row', { title: commitTitle(c), who: who(c), when: when(c.at) })}
          testID={`version-${c.id}`}
        >
          <View
            class={`h-8 w-8 items-center justify-center rounded-(--radius-full) ${c.author.kind === 'agent' ? 'bg-primary-container' : 'bg-secondary-container'}`}
          >
            <Icon name={icon(c)} size={16} tone={c.author.kind === 'agent' ? 'on-primary-container' : 'on-secondary-container'} />
          </View>
          <View class="min-w-0 flex-1 gap-(--space-2)">
            <View>
              <Text class="line-clamp-2 text-(length:--type-body-medium) leading-(--type-body-medium-line) font-medium text-foreground">{commitTitle(c)}</Text>
              <Text class="truncate tabular-nums text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">
                {[who(c), when(c.at), props.latest ? tr('history.now') : ''].filter(Boolean).join(' · ')}
              </Text>
            </View>
            <If when={waits() || c.confidence || (c.changes.length && c.op !== 'start')}>
              <View class="flex-row flex-wrap gap-(--space-1)">
                {waits() ? (
                  <Chip label={tr('history.waiting')} count={waitingIn(c) ? String(waitingIn(c)) : undefined} icon="eye" tone="primary" size="sm" />
                ) : null}
                {waits() ? (
                  // all of this step's elements at once: kept, or taken back
                  <View class="flex-row items-center gap-(--space-1)">
                    <Button
                      label={tr('history.accept_step')}
                      icon="check-check"
                      variant="tonal"
                      size="sm"
                      onPress={() => void decideStep(c, 'accept')}
                      testID={`accept-step-${c.id}`}
                    />
                    <Button
                      label={tr('history.reject_step')}
                      icon="undo-2"
                      variant="text"
                      size="sm"
                      onPress={() => void decideStep(c, 'rollback')}
                      testID={`reject-step-${c.id}`}
                    />
                  </View>
                ) : null}
                <ConfidenceChip c={c.confidence} />
                {c.op !== 'start'
                  ? c.changes.slice(0, 3).map((x) => <Chip size="sm" label={fileName(x.path)} icon={FILE_ICON(x.path)} ink={fileInk(x.path)} />)
                  : null}
                {c.op !== 'start' && c.changes.length > 3 ? <Chip size="sm" label={`+${c.changes.length - 3}`} /> : null}
              </View>
            </If>
          </View>
        </Press>
        {/* taking back this step alone: shown while the pointer is over it (opened, the detail has it as a button) */}
        <View class="w-10 items-center pt-(--space-1)">
          <If when={undoable() && hovered() === c.id && !opened()}>
            <IconButton
              icon="undo-2"
              label={tr('history.undo_step')}
              size="sm"
              onPress={async () => {
                const w = here();
                if (!changes()[`${c.parent}..${c.id}`]) await loadChanges(c.parent!, c.id);
                await w.run(() => takeBack(c));
              }}
              testID={`undo-step-${c.id}`}
            />
          </If>
        </View>
      </View>
      <If when={opened()}>
        <Detail c={c} />
      </If>
    </View>
  );
}

/** Steps in runs: an agent's batch (or one conversation turn) is one card, anything else a card of its own. */
export function runsOf(cs: Commit[]) {
  const keyOf = (c: Commit) => batches().find((b) => b.commits.includes(c.id))?.from ?? (c.author.by ? JSON.stringify(c.author.by) : c.id);
  const runs: Commit[][] = [];
  let last = '';
  for (const c of cs) {
    const k = keyOf(c);
    if (runs.length && k === last) runs.at(-1)!.push(c);
    else runs.push([c]);
    last = k;
  }
  return runs;
}

/** Which steps show (this tab's or the whole project's) and naming the version now: the panel's tools for its history. */
/** The panel header's tools: which changes are listed (this tab's or the whole project's), and keeping a snapshot. */
export function HistoryScope() {
  return (
    <>
      <IconButton
        icon={onlyHere() ? 'app-window' : 'layers'}
        label={onlyHere() ? tr('history.this_tab') : tr('history.whole_project')}
        size="sm"
        onPress={() => onlyHere.set(!onlyHere())}
        testID="history-scope"
      />
      <IconButton
        icon="list-filter"
        label={onlyWaiting() ? tr('review.show_all') : tr('review.only_waiting')}
        size="sm"
        selected={onlyWaiting()}
        onPress={() => onlyWaiting.set(!onlyWaiting())}
        testID="history-only-waiting"
      />
      <IconButton icon="bookmark" label={tr('history.snapshot')} size="sm" onPress={() => naming.set(!naming())} testID="snapshot" />
    </>
  );
}

/** Naming a snapshot, under the panel's head while the header's bookmark is on. */
export function HistoryTools() {
  const snap = async () => {
    const n = snapName().trim();
    if (!n) return;
    const w = here();
    await op('snapshot', { name: n });
    await w.run(() => {
      naming.set(false);
      snapName.set('');
      return loadVersions();
    });
  };
  return (
    <If when={naming()}>
      <View class="flex-row items-center gap-(--space-2)">
        <View class="flex-1">
          <TextField
            value={snapName()}
            onChange={snapName.set}
            onSubmit={() => void snap()}
            autoFocus
            label={tr('history.snapshot_name')}
            placeholder={tr('history.snapshot_placeholder')}
            testID="snapshot-name"
          />
        </View>
        <Button label={tr('history.save')} size="sm" onPress={() => void snap()} testID="snapshot-save" />
      </View>
    </If>
  );
}
