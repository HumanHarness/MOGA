// History: every change to what the video is made of, newest first, by the person or an agent (with the conversation
// turn that made it). A row opens what changed field by field; any version can be restored, or undone back to just
// before it. Restoring is a change of its own, so it can be undone too. A snapshot names the version as it is now.
import { computed, Scroll, signal, Text, View } from 'nsh';
import { Button as Press } from 'nsh/base';
import { Button, IconButton } from '../ui/button';
import { Chip } from '../ui/chip';
import { TextField } from '../ui/field';
import { Empty } from '../ui/surface';
import { Icon, type IconName } from '../ui/icon';
import { op, type Commit } from '../api';
import { activeTab, asset, composition, loadVersions, restoreTo, versions } from '../store';
import { openSide } from '../panels';
import { batches, changes, focused, KIND_ICON, loadChanges, openCompare, sourceOf, unitName, unitState } from './review';
import { chipText } from './compare';
import { t as tr } from 'nsh/i18n';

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
  'answer_finding',
  'judge',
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
  p.startsWith('compositions/') ? 'clapperboard' : p.startsWith('assets/') ? 'shapes' : p.startsWith('library/templates/') ? 'layout-template' : 'sticky-note';
/** "/scenes/intro/layers/headline/props/y" → "intro › headline › props.y" */
export function fieldName(path: string) {
  const parts = path.split('/').filter((x) => x && x !== 'scenes' && x !== 'layers' && x !== 'assets');
  const i = parts.findIndex((x) => ['props', 'anim', 'meta', 'motion', 'preview'].includes(x));
  return i < 0 ? parts.join(' › ') : [...parts.slice(0, i), parts.slice(i).join('.')].join(' › ');
}

const onlyHere = signal(true);
const open = signal<string | null>(null);
/** Opens the history on one change (from a note's thread). */
export function showVersion(id: string) {
  onlyHere.set(false);
  open.set(id);
  openSide('history');
}
const naming = signal(false);
const snapName = signal('');
const here = computed(() => (composition() ? `compositions/${composition()}.json` : asset() ? `assets/${asset()}.json` : null));
const shown = computed(() => {
  const h = here();
  return onlyHere() && h ? versions().filter((c) => c.op === 'start' || c.changes.some((x) => x.path === h)) : versions();
});

function Detail(props: { c: Commit }) {
  const c = props.c;
  // what the step did, element by element, in words: each opens before and after in the preview, on that element
  const key = c.parent ? `${c.parent}..${c.id}` : '';
  if (c.parent && !changes()[key]) void loadChanges(c.parent, c.id);
  const units = computed(() => changes()[key]?.units ?? []);
  const title = commitTitle(c);
  return (
    <View class="gap-(--space-3) px-(--space-3) pt-(--space-2) pb-(--space-4)" testID={`version-detail-${c.id}`}>
      <View class="gap-(--space-1)">
        {units().map((u) => {
          const state = () => unitState(u);
          const on = () => focused() === u.id && activeTab()?.compare?.to === c.id;
          return (
            <Press
              onPress={() => openCompare({ from: c.parent!, to: c.id, title, unit: u })}
              selected={on()}
              // the element being compared keeps its highlight while the pointer still rests on it
              class={`flex-row items-center gap-(--space-2) rounded-(--radius-sm) px-(--space-2) py-(--space-1) ${on() ? 'bg-secondary-container' : 'hover:bg-accent'}`}
              accessibilityLabel={tr('review.compare_unit', { name: unitName(u) })}
              testID={`version-unit-${u.id}`}
            >
              <Icon name={KIND_ICON[u.kind]} size={16} tone={u.status === 'added' ? 'good-foreground' : u.status === 'removed' ? 'destructive' : 'primary'} />
              <Text class="flex-1 truncate tabular-nums text-(length:--type-body-small) leading-(--type-body-small-line) text-foreground">{chipText(u)}</Text>
              {state() ? <Chip label={state()!.label} icon={state()!.icon} tone={state()!.tone} size="sm" /> : null}
            </Press>
          );
        })}
      </View>
      <View class="flex-row flex-wrap gap-(--space-2)">
        <If when={c.parent}>
          <Button
            label={tr('history.compare')}
            icon="git-compare"
            variant="tonal"
            size="sm"
            onPress={() => openCompare({ from: c.parent!, to: c.id, title: commitTitle(c) })}
            testID="version-compare"
          />
        </If>
        <Button label={tr('history.restore')} icon="rotate-ccw-clock" variant="tonal" size="sm" onPress={() => void restoreTo(c.id)} testID="version-restore" />
        <If when={c.parent}>
          <Button label={tr('history.before')} icon="undo-2" variant="text" size="sm" onPress={() => void restoreTo(c.id, true)} testID="version-before" />
        </If>
      </View>
    </View>
  );
}

function Row(props: { c: Commit; latest: boolean }) {
  const c = props.c;
  const opened = () => open() === c.id;
  // an agent's step in a batch no one has looked at yet
  const waiting = () => batches().some((b) => b.pending.length && b.commits.includes(c.id));
  return (
    <View class={`rounded-(--radius-lg) ${opened() ? 'bg-surface-container-high' : ''}`}>
      <Press
        onPress={() => {
          open.set(opened() ? null : c.id);
          // a step opens before and after in the preview, to look at and keep or take back there
          if (!opened() || !c.parent || c.op === 'start') return;
          openCompare({ from: c.parent, to: c.id, title: commitTitle(c) });
        }}
        selected={opened()}
        class="flex-row items-start gap-(--space-3) rounded-(--radius-lg) px-(--space-3) py-(--space-2) hover:bg-accent"
        accessibilityLabel={tr('history.row', { title: commitTitle(c), who: who(c), when: when(c.at) })}
        testID={`version-${c.id}`}
      >
        <View
          class={`h-8 w-8 items-center justify-center rounded-(--radius-full) ${c.author.kind === 'agent' ? 'bg-primary-container' : 'bg-secondary-container'}`}
        >
          <Icon name={icon(c)} size={16} tone={c.author.kind === 'agent' ? 'on-primary-container' : 'on-secondary-container'} />
        </View>
        <View class="flex-1 gap-(--space-1)">
          <Text class="text-(length:--type-body-medium) leading-(--type-body-medium-line) font-medium text-foreground">{commitTitle(c)}</Text>
          <View class="flex-row flex-wrap items-center gap-(--space-2)">
            <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">
              {[who(c), when(c.at), props.latest ? tr('history.now') : ''].filter(Boolean).join(' · ')}
            </Text>
            {waiting() ? <Chip label={tr('history.waiting')} icon="eye" tone="primary" size="sm" /> : null}
          </View>
          <If when={c.changes.length && c.op !== 'start'}>
            <View class="flex-row flex-wrap gap-(--space-1)">
              {c.changes.slice(0, 4).map((x) => (
                <Chip label={fileName(x.path)} icon={FILE_ICON(x.path)} />
              ))}
              {c.changes.length > 4 ? <Chip label={`+${c.changes.length - 4}`} /> : null}
            </View>
          </If>
        </View>
      </Press>
      <If when={opened()}>
        <Detail c={c} />
      </If>
    </View>
  );
}

export function HistoryPane() {
  void loadVersions();
  const snap = async () => {
    const n = snapName().trim();
    if (!n) return;
    await op('snapshot', { name: n });
    naming.set(false);
    snapName.set('');
    await loadVersions();
  };
  return (
    <View class="flex-1 gap-(--space-2)">
      <View class="flex-row items-center gap-(--space-2) px-(--space-4)">
        <Chip label={tr('history.this_tab')} icon="app-window" selected={onlyHere()} onPress={() => onlyHere.set(true)} testID="history-here" />
        <Chip label={tr('history.whole_project')} icon="layers" selected={!onlyHere()} onPress={() => onlyHere.set(false)} testID="history-all" />
        <View class="flex-1" />
        <IconButton icon="bookmark" label={tr('history.snapshot')} size="sm" onPress={() => naming.set(!naming())} testID="snapshot" />
      </View>
      <If when={naming()}>
        <View class="flex-row items-center gap-(--space-2) px-(--space-4)">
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
      <Scroll class="flex-1" contentClass="gap-(--space-1) px-(--space-2) pb-(--space-4)" testID="history">
        {shown().map((c, k) => (
          <Row c={c} latest={k === 0 && c.id === versions()[0]?.id} />
        ))}
        <If when={!shown().length}>
          <Empty icon="rotate-ccw-clock" title={tr('history.empty_title')} body={tr('history.empty_body')} />
        </If>
      </Scroll>
    </View>
  );
}
