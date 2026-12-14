// History: every version of what the video is made of, newest first, one row each, by the person or an agent, as a
// document's version history reads. On the desktop it opens from the preview header (history-popover.tsx), on the
// element or composition in front first; a phone keeps it as a section of its own. A row opens that version before and after in the preview (side by side, with the
// changes outlined); asking for the panel shows the newest one. A version is kept, taken back or restored whole, never
// element by element: an agent's version still waiting is accepted or rejected from its row, any other one restored
// from its row, and gone back to just before it from the preview's compare bar. Taking back and restoring are versions
// of their own, so they can be undone too. A version made for a comment shows that comment's words; a snapshot names
// the version. A version that only changed the project's code is left out unless asked (history-list.ts), and a row
// names the compositions its version changed as chips under its title.
import { effect, Scroll, signal, Text, View } from 'nsh';
import { Button as Press } from 'nsh/base';
import { Button, Hint, IconButton } from '../ui/button';
import { TextField } from '../ui/field';
import { Empty } from '../ui/surface';
import { Icon, type IconName } from '../ui/icon';
import { cornersOf, ListCard } from '../ui/list';
import { rpc, type Commit, type Unit } from '../api';
import {
  active,
  activeTab,
  composition,
  docItem,
  info,
  loadVersions,
  mediaFile,
  refresh,
  restoreTo,
  reviseProject,
  tabs,
  tell,
  timeline,
  versions,
} from '../store';
import { layerFocus } from './layer-focus';
import { Chip } from '../ui/chip';
import { compositionIcon, compositionLabel } from './labels';
import { compositionsOf, otherFiles, shown, tabComposition } from './history-list';
import { RightMenu, type MenuEntries } from '../ui/menu';
import { copy } from './copy';
import { asked, openSide } from '../panels';
import { accept, batches, changes, loadChanges, openCompare, rollback, sourceOf, unitName } from './review';
import { CompareBar, comparing, inChat, inline, InlineCompare, target } from './compare';
import { t as tr } from 'nsh/i18n';
import { here, perScope, scoped } from '../scope';
import { spot } from '../ui/spot';

const OPS_WORDED = [
  'start',
  'outside',
  'put_composition',
  'patch_composition',
  'set_props',
  'set_keyframe',
  'set_param',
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
] as const;
const OPS = new Set<string>(OPS_WORDED);
/** An operation in words, in the app's language; one without words keeps its name. */
export const opName = (o: string) => (OPS.has(o) ? tr(`op.${o as (typeof OPS_WORDED)[number]}`) : o);
/** What a commit did, in words: a snapshot's name, the message the author wrote, or the operation and what it touched. */
export function commitTitle(c: Commit) {
  if (c.snapshot) return c.snapshot;
  // the server words these two itself
  if (c.op === 'start' && c.message === '开始记录') return tr('history.start');
  if (c.op === 'outside' && c.message === '在 MOGA 之外改的') return tr('history.outside_change');
  if (c.message === c.op || c.message.startsWith(c.op + ' ')) return opName(c.op) + c.message.slice(c.op.length);
  return c.message;
}
/** Who made a change, and on which device when it was made on another one (live sync). */
const who = (c: Commit) => (c.synced && c.device ? `${author(c)} · ${c.device.name}` : author(c));
const author = (c: Commit) =>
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
const naming = scoped(false);
/** Every version listed, the code-only ones too. */
const everyVersion = scoped(false);
const snapName = scoped('');
/** The panel's guide is done: the name it typed goes away. */
export function resetHistory() {
  naming.set(false);
  snapName.set('');
}

/** A version that has a version before it to be compared with. */
const comparable = (c: Commit) => !!c.parent && c.op !== 'start';
/** Opens a version before and after in the preview. */
export function lookAt(c: Commit) {
  if (!comparable(c)) return;
  openCompare({ from: c.parent!, to: c.id, title: commitTitle(c), composition: shownIn(c) });
}
/** The composition a version is looked at in: the one open when the version changed it (or changed no composition),
 * else the first one it changed, so a version is never shown on a composition it did not touch (or on none, before
 * any is open). */
export function shownIn(c: Commit) {
  const touched = compositionsOf(c);
  const open = tabComposition(activeTab()) ?? composition();
  return open && (!touched.length || touched.includes(open)) ? undefined : touched[0];
}
/** Opens the history on one version (from a note's thread): before and after in the preview. */
export function showVersion(id: string) {
  openSide('history');
  const c = versions().find((x) => x.id === id);
  if (c) lookAt(c);
}
/** The version the tab in front's compare mode looks at (a change, not the tab against a version). */
const looked = () => (comparing() && !target()?.grid && !against() ? (target()?.to ?? null) : null);
/** The tab in front is its own composition or element looked at as it is now against a version (diffAgainst). */
export const against = () => !!activeTab()?.compare?.against;
/** At the start of the compare bar, before how the two versions are looked at: the tab out of compare mode, back to its
 * composition or element as it is. A filled pill, the bar's one, so the way out is found at once; not the bad colour,
 * since leaving changes nothing. */
export function ExitCompare() {
  return <Button label={tr('history.diff_close')} icon="x" size="md" onPress={endDiff} testID="diff-close" />;
}

/** At the end of the compare bar, with the history row's icons and a word each: the version looked at taken back (only
 * what it changed, later versions kept; a version still waiting is rejected), or against a version, the element or
 * composition in front back to that version. The longer words are what a screen reader says. */
export function RevertButton() {
  const c = () => versions().find((x) => x.id === looked());
  return (
    <>
      <If when={!against() && c()?.parent && !target()?.chat}>
        <Button
          label={tr('history.revert_short')}
          accessibilityLabel={tr('history.revert')}
          icon="undo-2"
          variant="tonal"
          size="md"
          onPress={() => {
            const v = c()!;
            void (waitsFor(v) ? decideVersion(v, 'rollback') : revertChange(v, null));
          }}
          testID="compare-revert"
        />
      </If>
      <If when={against() && activeTab()?.kind !== 'tsx'}>
        <Button
          label={tr('history.restore_short')}
          accessibilityLabel={tr('history.restore')}
          icon="rotate-ccw-clock"
          variant="tonal"
          size="md"
          onPress={() => {
            const from = target()!.from;
            const s = scopeInFront();
            endDiff();
            void restoreIn(s, from);
          }}
          testID="diff-restore"
        />
      </If>
    </>
  );
}

/** The element or composition in front of the preview, whose versions the popover's first tab lists (null: a
 * picture, a text…). */
export function scopeInFront(): Scope {
  const f = layerFocus();
  if (f) return { composition: f.composition, element: f.layer };
  const c = tabComposition(activeTab()) ?? composition();
  return c && !docItem() && !mediaFile() ? { composition: c } : null;
}
/** Looks at what is in front as it is now against a version, in its own tab's compare mode: the compare bar's ✕ ends it. */
export function diffAgainst(c: Commit, s: Scope) {
  const head = versions()[0]?.id;
  if (!head || head === c.id) return;
  openCompare({
    from: c.id,
    to: head,
    title: tr('history.diff_title', { title: commitTitle(c) }),
    composition: s?.composition,
    element: s?.element,
    against: true,
  });
}
/** The tab in front back to itself, out of compare mode. */
export function endDiff() {
  const i = active();
  tabs.set(tabs().map((t, k) => (k === i ? { ...t, compare: undefined } : t)));
}
/** Takes back one version: in a scope, only what it did there (each element back to how it was just before it, as the
 * files are now, so later changes elsewhere stay); for the whole project, field by field as `revert` does. A version
 * that only changed a component's code is reverted whole. */
export async function revertChange(c: Commit, s: Scope) {
  if (!c.parent) return;
  const w = here();
  const whole = async () => {
    await rpc('revert', { commit: c.id }, w);
    await w.run(() => {
      reviseProject();
      return Promise.all([refresh(), loadVersions()]);
    });
  };
  try {
    if (!s || c.changes.every((x) => x.path.startsWith('components/'))) return await whole();
    const all = changes()[`${c.parent}..${c.id}`] ?? (await loadChanges(c.parent, c.id));
    const units = (all?.units ?? []).filter((u) => inScope(u, s));
    if (units.length) await w.run(() => rollback(c.parent!, c.id, units));
  } catch (e) {
    w.run(() => tell((e as Error).message));
  }
}

/** What a list of versions is about: one element of a composition (a layer's tab), a composition, or (null) the whole
 * project. Going back in one goes back in that only, the rest of the project as it is now. */
export type Scope = { composition: string; element?: string } | null;
/** Whether a waiting element of an agent's change is in the scope. */
const inScope = (u: Unit, s: Scope) => !s || (u.composition === s.composition && (!s.element || u.layer === s.element || u.scene === s.element));
/** Restores a version (before: to just before it) in a scope: one element, one composition, or the whole project. */
export async function restoreIn(s: Scope, commit: string, before = false) {
  if (!s) return restoreTo(commit, before);
  const w = here();
  await rpc(
    'restore',
    {
      commit,
      before,
      ...(s.element ? { composition: s.composition, element: s.element } : { paths: [`compositions/${s.composition}.json`] }),
    },
    w,
  );
  await w.run(() => {
    reviseProject();
    return Promise.all([refresh(), loadVersions()]);
  });
}

/** The batch a version's agent changes wait in, with those of its elements no one has decided on yet (in the scope). */
function waitingOf(c: Commit, s: Scope = null) {
  const b = batches().find((x) => x.pending.length && x.commits.includes(c.id));
  if (!b || !c.parent) return null;
  const own = changes()[`${c.parent}..${c.id}`];
  if (!own) {
    void loadChanges(c.parent, c.id);
    return null;
  }
  const units = b.pending.filter((p) => own.units.some((u) => u.id === p.id) && inScope(p, s));
  return units.length ? { b, units } : null;
}
/** An agent's version no one has looked at yet. */
export const waitsFor = (c: Commit, s: Scope = null) => !!waitingOf(c, s);
/** Keeps, or takes back, a whole version still waiting (what of it is in the scope), in one press. */
export async function decideVersion(c: Commit, how: 'accept' | 'rollback', s: Scope = null) {
  const w = waitingOf(c, s);
  if (!w) return;
  await (how === 'accept' ? accept(w.b.from, w.b.to, w.units) : rollback(w.b.from, w.b.to, w.units));
}
/** Goes back to just before a version: a version still waiting is taken back (rejected), any other one the whole project
 * is restored to how it was before it, as a version of its own. */
export async function revertVersion(id: string, s: Scope = null, listed?: Commit) {
  const c = listed ?? versions().find((x) => x.id === id);
  if (!c?.parent) return;
  if (waitsFor(c, s)) return decideVersion(c, 'rollback', s);
  await restoreIn(s, c.id, true);
}

/** The elements a version changed, by name (while they load, the files it changed other than its compositions, which
 * its chips name). */
function namesOf(c: Commit) {
  const own = c.parent ? changes()[`${c.parent}..${c.id}`] : undefined;
  const all = own ? [...new Set(own.units.filter((u) => u.kind !== 'composition').map(unitName))] : otherFiles(c);
  return all.length > 2 ? `${all.slice(0, 2).join('、')} +${all.length - 2}` : all.join('、');
}
/** The comment (or good or bad mark) a version was made for, in its own words: the agent names it, or the comment's
 * thread names the version. */
function madeFor(c: Commit) {
  const tl = timeline();
  if (!tl) return null;
  const note = tl.notes.find(
    (n) => !!c.feedback?.includes(n.id) || !!n.thread?.some((r) => r.commit === c.id) || !!n.attempts?.some((a) => a.commits.includes(c.id)),
  );
  const text = note?.text ?? tl.examples.find((e) => c.feedback?.includes(e.id))?.note ?? '';
  return text.trim() || null;
}

/** How many compositions a row names before one chip counts the rest. */
const SHOWN = 3;
/** The compositions a version changed, as chips in their own colour and icon under its title: what it applied to. */
function Compositions(props: { c: Commit }) {
  const names = compositionsOf(props.c);
  const title = (n: string) => info()?.compositions.find((x) => x.name === n)?.title || n;
  const all = () => names.map(title).join(tr('common.list_sep'));
  return (
    <If when={names.length && props.c.op !== 'start'}>
      <View
        class="min-w-0 flex-row flex-wrap items-center gap-(--space-1)"
        accessibilityLabel={tr('history.compositions', { names: all() })}
        testID={`version-compositions-${props.c.id}`}
      >
        {names.slice(0, SHOWN).map((n) => (
          <View class="min-w-0 max-w-40">
            <Chip
              label={title(n)}
              icon={compositionIcon(n)}
              look={compositionLabel(n)}
              size="sm"
              gone={!!info() && !info()!.compositions.some((x) => x.name === n)}
              testID={`version-composition-${props.c.id}-${n}`}
            />
          </View>
        ))}
        <If when={names.length > SHOWN}>
          <Chip label={`+${names.length - SHOWN}`} size="sm" hint={names.slice(SHOWN).map(title).join(tr('common.list_sep'))} />
        </If>
      </View>
    </If>
  );
}

/** Who made a version, as its icon. */
function Avatar(props: { c: Commit }) {
  const agent = props.c.author.kind === 'agent';
  return (
    <View class={`h-6 w-6 items-center justify-center rounded-(--radius-full) ${agent ? 'bg-primary-container' : 'bg-secondary-container'}`}>
      <Icon name={icon(props.c)} size={14} tone={agent ? 'on-primary-container' : 'on-secondary-container'} />
    </View>
  );
}

/** A version's right-click menu: what its row's buttons do (compare, keep or take back one still waiting, restore it, go
 * back to before it), and its id to copy. */
function versionMenu(c: Commit, latest: boolean, s: Scope): MenuEntries {
  const waits = waitsFor(c, s);
  const canRestore = !s || activeTab()?.kind !== 'tsx';
  return [
    comparable(c) && { label: tr('history.compare'), icon: 'git-compare', onSelect: () => lookAt(c), testID: `version-menu-compare-${c.id}` },
    !latest && { label: tr('history.diff_now'), icon: 'scan-eye', onSelect: () => diffAgainst(c, s), testID: `version-menu-diff-${c.id}` },
    { type: 'separator' },
    waits && { label: tr('history.accept'), icon: 'check', onSelect: () => void decideVersion(c, 'accept', s), testID: `version-menu-accept-${c.id}` },
    waits && { label: tr('history.reject'), icon: 'x', onSelect: () => void decideVersion(c, 'rollback', s), testID: `version-menu-reject-${c.id}` },
    !waits &&
      canRestore &&
      comparable(c) &&
      !latest && { label: tr('history.restore'), icon: 'rotate-ccw-clock', onSelect: () => void restoreIn(s, c.id), testID: `version-menu-restore-${c.id}` },
    !waits && comparable(c) && { label: tr('history.revert'), icon: 'undo-2', onSelect: () => void revertChange(c, s), testID: `version-menu-revert-${c.id}` },
    !waits &&
      canRestore &&
      !!c.parent && { label: tr('history.before'), icon: 'clock', onSelect: () => void revertVersion(c.id, s, c), testID: `version-menu-before-${c.id}` },
    { type: 'separator' },
    { label: tr('menu.copy_id'), icon: 'hash', onSelect: () => void copy(c.id, c.id.slice(0, 8)), testID: `version-menu-copy-${c.id}` },
  ];
}

/** One version, one row: who as the badge, what, the elements it changed (or the comment it was made for), when. Pressed,
 * it opens before and after in the preview. Still waiting, it is accepted or rejected whole; otherwise it can be
 * restored, from its row while the pointer is over it or it is open. */
export function Row(props: { c: Commit; latest: boolean; index: number; count: number; scope?: Scope }) {
  const c = props.c;
  const s = props.scope ?? null;
  const over = signal(false);
  // the tab in front comparing this version, or looked at against it
  const opened = () => looked() === c.id || (against() && target()?.from === c.id);
  const waits = () => waitsFor(c, s);
  const why = () => madeFor(c);
  return (
    <RightMenu items={() => versionMenu(c, props.latest, s)}>
      <View
        class={`${cornersOf(props.index, props.count)} ${opened() ? 'bg-secondary-container' : 'bg-surface-container-highest'} py-(--space-2) pr-(--space-2)`}
        onMouseEnter={() => over.set(true)}
        onMouseLeave={() => over.set(false)}
        testID={`version-row-${c.id}`}
      >
        <View class="min-h-8 flex-row items-center gap-(--space-1)">
          <Press
            onPress={() => lookAt(c)}
            selected={opened()}
            disabled={!comparable(c)}
            // the guide points at the newest version listed
            ref={spot(props.index === 0 ? 'version-latest' : undefined)}
            class="min-w-0 flex-1 flex-row items-center gap-(--space-3) pl-(--space-3) pr-(--space-1)"
            accessibilityLabel={tr('history.row', { title: commitTitle(c), who: who(c), when: when(c.at) })}
            tooltip={<Hint>{[who(c), when(c.at), props.latest ? tr('history.now') : ''].filter(Boolean).join(' · ')}</Hint>}
            testID={`version-${c.id}`}
          >
            <Avatar c={c} />
            <View class="min-w-0 flex-1 gap-(--space-1)">
              <View class="min-w-0 flex-row items-baseline gap-(--space-2)">
                <Text class="min-w-0 shrink truncate text-(length:--type-body-medium) leading-(--type-body-medium-line) font-medium text-foreground">
                  {commitTitle(c)}
                </Text>
                <Text class="min-w-0 flex-1 truncate text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">
                  {c.op !== 'start' && !why() ? namesOf(c) : ''}
                </Text>
                <Text class="shrink-0 tabular-nums text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">
                  {/* made on another device (live sync): which, so a change that just appeared says where it came from */}
                  {c.synced && c.device ? `${c.device.name} · ${when(c.at)}` : when(c.at)}
                </Text>
              </View>
              {/* what it applied to: the compositions it changed */}
              <Compositions c={c} />
              {/* made for a comment: what was said, so the version reads as its answer */}
              <If when={why()}>
                <View class="min-w-0 flex-row items-center gap-(--space-2)" testID={`version-feedback-${c.id}`}>
                  <Icon name="message-square" size={14} tone="muted-foreground" />
                  <Text class="min-w-0 flex-1 truncate text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">{why()!}</Text>
                </View>
              </If>
            </View>
          </Press>
          {/* what is in front now against this version (a waiting one too) */}
          <If when={!props.latest && (over() || opened())}>
            <IconButton icon="scan-eye" label={tr('history.diff_now')} size="sm" onPress={() => diffAgainst(c, s)} testID={`diff-${c.id}`} />
          </If>
          <If
            when={waits()}
            else={
              <If when={!props.latest && (over() || opened())}>
                {/* taking this one change back, or going back to it */}
                <If when={comparable(c)}>
                  <IconButton icon="undo-2" label={tr('history.revert')} size="sm" onPress={() => void revertChange(c, s)} testID={`revert-${c.id}`} />
                  <If when={!s || activeTab()?.kind !== 'tsx'}>
                    <IconButton
                      icon="rotate-ccw-clock"
                      label={tr('history.restore')}
                      size="sm"
                      onPress={() => void restoreIn(s, c.id)}
                      testID={`restore-${c.id}`}
                    />
                  </If>
                </If>
              </If>
            }
          >
            <IconButton
              icon="check"
              label={tr('history.accept')}
              size="sm"
              onPress={() => void decideVersion(c, 'accept', s)}
              testID={`accept-version-${c.id}`}
            />
            <IconButton
              icon="x"
              label={tr('history.reject')}
              size="sm"
              onPress={() => void decideVersion(c, 'rollback', s)}
              testID={`reject-version-${c.id}`}
            />
          </If>
        </View>
      </View>
    </RightMenu>
  );
}

/** The panel header's tool: naming the version now (a snapshot). */
export function SnapshotButton() {
  return <IconButton icon="bookmark" label={tr('history.snapshot')} size="sm" selected={naming()} onPress={() => naming.set(!naming())} testID="snapshot" />;
}

/** Naming a snapshot, at the head of the list while the header's bookmark is on. */
export function HistoryTools() {
  const snap = async () => {
    const n = snapName().trim();
    if (!n) return;
    const w = here();
    await rpc('snapshot', { name: n }, w);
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

/** Held at the top of the panel while a version is open, as a conversation's name is over it: which version the preview
 * compares, and closing it. */
function Looking() {
  const c = () => versions().find((x) => x.id === looked());
  return (
    <If when={c()}>
      <View
        class="flex-row items-center gap-(--space-2) rounded-(--radius-lg) bg-surface-container-high py-(--space-1) pl-(--space-3) pr-(--space-1)"
        testID="history-looking"
      >
        <Icon name="git-compare" size={16} tone="muted-foreground" />
        <Text class="min-w-0 flex-1 truncate text-(length:--type-label-large) leading-(--type-label-large-line) font-medium text-foreground">
          {commitTitle(c()!)}
        </Text>
        <Text class="shrink-0 tabular-nums text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">{when(c()!.at)}</Text>
        <IconButton icon="x" label={tr('history.close_compare')} size="sm" onPress={endDiff} testID="history-looking-close" />
      </View>
    </If>
  );
}

/** Asking for the panel (its rail switch) shows the newest version before and after, unless a compare is in front
 * already. Showing at launch asks nothing: the app opens on the composition, not on a compare. */
const opening = perScope(() => ({ seen: 0 }));

export function HistoryPane() {
  void loadVersions();
  const once = opening();
  effect(() => {
    const a = asked();
    const newest = versions().find(comparable);
    if (a.id !== 'history' || a.n <= once.seen || !newest) return;
    once.seen = a.n;
    if (!comparing()) lookAt(newest);
  });
  return (
    <View class="flex-1" testID="history-pane">
      {/* held over the list only while a version is compared: nothing, and no room, otherwise */}
      <If when={looked() || (inline() && !inChat())}>
        <View class="gap-(--space-2) px-(--space-4) pb-(--space-2) pt-(--space-1)">
          <Looking />
          {/* no preview on screen: the version before and after, held in view over the list while it scrolls */}
          <If when={inline() && !inChat()}>
            <InlineCompare bar={<CompareBar start={<ExitCompare />} end={<RevertButton />} />} />
          </If>
        </View>
      </If>
      <ProjectVersions />
    </View>
  );
}

/** Every version of the whole project, newest first: naming one now at the head, and the code-only ones behind a press. */
export function ProjectVersions() {
  const latest = () => versions()[0]?.id;
  // a version that only changed code is left out, unless one still waits for a look or every one is asked for
  const list = () => shown(versions(), { all: everyVersion(), keep: (c) => waitsFor(c) });
  const quiet = () => shown(versions(), { keep: (c) => waitsFor(c) }).hidden;
  return (
    <Scroll class="flex-1" contentClass="gap-(--space-2) px-(--space-4) pt-(--space-1) pb-(--space-6)" testID="history">
      <HistoryTools />
      <ListCard>
        {list().list.map((c, i) => (
          <Row c={c} latest={c.id === latest()} index={i} count={list().list.length} />
        ))}
      </ListCard>
      <If when={quiet()}>
        <View class="items-center">
          <Button
            label={everyVersion() ? tr('history.quiet_hide') : tr('history.quiet_show', { n: quiet() })}
            variant="text"
            size="sm"
            onPress={() => everyVersion.set(!everyVersion())}
            testID="history-quiet"
          />
        </View>
      </If>
      <If when={!versions().length}>
        <Empty icon="rotate-ccw-clock" title={tr('history.empty_title')} body={tr('history.empty_body')} />
      </If>
    </Scroll>
  );
}

/** An element's versions, asked of the server once per element and newest version of the project (a diff per version
 * is the server's work); a composition's are the project's that changed its file. */
const elementLists = scoped<Record<string, Commit[]>>({});
const asking = perScope(() => new Set<string>());
export function versionsIn(s: NonNullable<Scope>): Commit[] | null {
  if (!s.element) return versions().filter((c) => c.op === 'start' || compositionsOf(c).includes(s.composition));
  const key = `${s.composition}#${s.element}@${versions()[0]?.id ?? ''}`;
  const got = elementLists()[key];
  const busy = asking();
  if (!got && !busy.has(key)) {
    busy.add(key);
    const w = here();
    void rpc('history', { composition: s.composition, element: s.element, limit: 200 }, w)
      .then(
        (v) => w.run(() => elementLists.set({ ...elementLists(), [key]: v })),
        () => w.run(() => elementLists.set({ ...elementLists(), [key]: [] })),
      )
      .finally(() => busy.delete(key));
  }
  return got ?? null;
}

/** The versions of one element or composition, newest first: each looked at before and after, and that element or
 * composition alone taken back to it, or to before it. */
export function ScopedVersions(props: { scope: NonNullable<Scope> }) {
  const list = () => versionsIn(props.scope);
  return (
    <Scroll class="flex-1" contentClass="gap-(--space-2) px-(--space-4) pt-(--space-1) pb-(--space-6)" testID="history-here">
      <If when={list()?.length}>
        <ListCard>
          {list()!.map((c, i) => (
            <Row c={c} latest={i === 0} index={i} count={list()!.length} scope={props.scope} />
          ))}
        </ListCard>
      </If>
      <If when={list() && !list()!.length}>
        <Empty icon="rotate-ccw-clock" title={tr('history.here_empty_title')} body={tr('history.here_empty_body')} />
      </If>
    </Scroll>
  );
}
