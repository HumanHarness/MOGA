// History: every change to what the video is made of, newest first, by the person or an agent (with the conversation
// turn that made it). A row opens what changed field by field; any version can be restored, or undone back to just
// before it. Restoring is a change of its own, so it can be undone too. A snapshot names the version as it is now.
import { computed, effect, Scroll, signal, Text, View } from 'nsh';
import { Button as Press } from 'nsh/base';
import { Button, IconButton } from '../ui/button';
import { Chip } from '../ui/chip';
import { TextField } from '../ui/field';
import { Empty } from '../ui/surface';
import { Icon, type IconName } from '../ui/icon';
import { op, type Commit, type Diff, type FieldChange } from '../api';
import { asset, composition, loadVersions, restoreTo, versions } from '../store';
import { openSide } from '../panels';
import { batches, openCompare, sourceOf } from './review';

export const OP: Record<string, string> = {
  start: '开始记录',
  outside: '在 MOGA 之外改的',
  put_composition: '写入合成',
  patch_composition: '改合成',
  set_props: '改属性',
  set_keyframe: '改关键帧',
  set_motion: '改动效',
  put_asset: '改素材',
  delete_composition: '删除合成',
  delete_asset: '删除素材',
  add_note: '加批注',
  resolve_note: '处理批注',
  answer_finding: '回答 AI 评审',
  judge: 'AI 评审',
  use_template: '用模板',
  promote_example: '存成模板',
  put_strings: '改翻译',
  accept_rule: '加规则',
  link_reference: '链接参考',
  restore: '恢复版本',
  undo: '撤回',
  redo: '重做',
  new_composition: '新建合成',
  set_format: '改画幅帧率',
};
/** What a commit did, in words: a snapshot's name, the message the author wrote, or the operation and what it touched. */
export function commitTitle(c: Commit) {
  if (c.snapshot) return c.snapshot;
  if (c.message === c.op || c.message.startsWith(c.op + ' ')) return (OP[c.op] ?? c.op) + c.message.slice(c.op.length);
  return c.message;
}
const who = (c: Commit) =>
  c.op === 'outside'
    ? '外部'
    : c.author.kind === 'agent'
      ? c.author.by
        ? 'Agent · 对话'
        : sourceOf({ by: null, client: c.author.client, surface: c.author.surface })
      : '我';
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
const short = (v: unknown) => {
  if (v === undefined) return '无';
  const s = typeof v === 'string' ? v : JSON.stringify(v);
  return s.length > 48 ? s.slice(0, 47) + '…' : s;
};

const onlyHere = signal(true);
const open = signal<string | null>(null);
/** Opens the history on one change (from a note's thread). */
export function showVersion(id: string) {
  onlyHere.set(false);
  open.set(id);
  openSide('history');
}
const diffs = signal<Record<string, Diff>>({});
const naming = signal(false);
const snapName = signal('');
const here = computed(() => (composition() ? `compositions/${composition()}.json` : asset() ? `assets/${asset()}.json` : null));
const shown = computed(() => {
  const h = here();
  return onlyHere() && h ? versions().filter((c) => c.op === 'start' || c.changes.some((x) => x.path === h)) : versions();
});
effect(() => {
  const id = open();
  const c = id && versions().find((x) => x.id === id);
  if (!c || !c.parent || diffs()[c.id]) return;
  void op<Diff>('diff', { from: c.parent, to: c.id }).then((d) => diffs.set({ ...diffs(), [c.id]: d }));
});

function Change(props: { f: FieldChange }) {
  const f = props.f;
  return (
    <View class="gap-(--space-1) rounded-(--radius-sm) bg-surface-container px-(--space-3) py-(--space-2)">
      <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) font-medium text-foreground">{fieldName(f.path)}</Text>
      <View class="flex-row flex-wrap items-center gap-(--space-2)">
        <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground line-through">{short(f.before)}</Text>
        <Icon name="chevron-right" size={16} tone="muted-foreground" />
        <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-foreground">{short(f.after)}</Text>
      </View>
    </View>
  );
}

function Detail(props: { c: Commit }) {
  const c = props.c;
  const d = computed(() => diffs()[c.id]);
  return (
    <View class="gap-(--space-3) px-(--space-3) pt-(--space-2) pb-(--space-4)" testID={`version-detail-${c.id}`}>
      {(d()?.files ?? []).map((f) => (
        <View class="gap-(--space-2)">
          <View class="flex-row items-center gap-(--space-2)">
            <Icon name={FILE_ICON(f.path)} size={16} tone="primary" />
            <Text class="tabular-nums text-(length:--type-body-small) leading-(--type-body-small-line) font-medium text-foreground">
              {fileName(f.path)}
              {f.status === 'added' ? ' · 新建' : f.status === 'removed' ? ' · 删除' : ` · 改了 ${f.changes.length} 处`}
            </Text>
          </View>
          {f.changes.slice(0, 12).map((x) => (
            <Change f={x} />
          ))}
          <If when={f.changes.length > 12}>
            <Text class="tabular-nums text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">
              还有 {String(f.changes.length - 12)} 处
            </Text>
          </If>
        </View>
      ))}
      <View class="flex-row flex-wrap gap-(--space-2)">
        <If when={c.parent}>
          <Button
            label="对比前后"
            icon="git-compare"
            variant="tonal"
            size="sm"
            onPress={() => openCompare({ from: c.parent!, to: c.id, title: commitTitle(c) })}
            testID="version-compare"
          />
        </If>
        <Button label="恢复到这个版本" icon="rotate-ccw-clock" variant="tonal" size="sm" onPress={() => void restoreTo(c.id)} testID="version-restore" />
        <If when={c.parent}>
          <Button label="回到这次之前" icon="undo-2" variant="text" size="sm" onPress={() => void restoreTo(c.id, true)} testID="version-before" />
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
        accessibilityLabel={`${commitTitle(c)}，${who(c)}，${when(c.at)}`}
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
              {[who(c), when(c.at), props.latest ? '现在' : ''].filter(Boolean).join(' · ')}
            </Text>
            {waiting() ? <Chip label="待看" icon="eye" tone="primary" size="sm" /> : null}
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
        <Chip label="这个标签" icon="app-window" selected={onlyHere()} onPress={() => onlyHere.set(true)} testID="history-here" />
        <Chip label="整个工程" icon="layers" selected={!onlyHere()} onPress={() => onlyHere.set(false)} testID="history-all" />
        <View class="flex-1" />
        <IconButton icon="bookmark" label="把现在存成一个版本" size="sm" onPress={() => naming.set(!naming())} testID="snapshot" />
      </View>
      <If when={naming()}>
        <View class="flex-row items-center gap-(--space-2) px-(--space-4)">
          <View class="flex-1">
            <TextField
              value={snapName()}
              onChange={snapName.set}
              onSubmit={() => void snap()}
              autoFocus
              label="版本的名字"
              placeholder="比如：给客户的第一版"
              testID="snapshot-name"
            />
          </View>
          <Button label="存" size="sm" onPress={() => void snap()} testID="snapshot-save" />
        </View>
      </If>
      <Scroll class="flex-1" contentClass="gap-(--space-1) px-(--space-2) pb-(--space-4)" testID="history">
        {shown().map((c, k) => (
          <Row c={c} latest={k === 0 && c.id === versions()[0]?.id} />
        ))}
        <If when={!shown().length}>
          <Empty icon="rotate-ccw-clock" title="还没有改动" body="之后每次改动（你做的或 Agent 做的）都会记在这里，可以对比和恢复。" />
        </If>
      </Scroll>
    </View>
  );
}
