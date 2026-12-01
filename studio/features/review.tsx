// Reviewing what an agent did, element by element, as a code review keeps or takes back each hunk. Under each reply
// that changed the project, a card lists the elements it touched (a layer, a scene, an asset…) with what it did to
// each; a person keeps one (接受), takes it back alone (回滚: everything else the reply did stays), or takes it back
// and says why (退回并说明): the reason becomes a bad note on the element and goes to the agent, which tries again.
// Pressing an element opens it before and after in the preview (features/compare.tsx). Nothing here edits: the agent
// edits, a person judges.
import { computed, effect, signal, Text, View } from 'nsh';
import { Button as Press } from 'nsh/base';
import { Button, IconButton } from '../ui/button';
import { Chip } from '../ui/chip';
import { TextField } from '../ui/field';
import { Icon, type IconName } from '../ui/icon';
import { op, type Changes, type Message, type Unit } from '../api';
import { composition as current, error, loadVersions, mention, openTab, playhead, playing, refresh, revision, send, tell, versions } from '../store';

// ---- what a change did, loaded once per from..to and again after every decision
export const changes = signal<Record<string, Changes>>({});
const keyOf = (from: string, to: string) => `${from}..${to}`;
export async function loadChanges(from: string, to: string) {
  const c = await op<Changes>('changes', { from, to }).catch(() => null);
  if (c) changes.set({ ...changes(), [keyOf(from, to)]: c });
  return c;
}

export const KIND_ICON: Record<Unit['kind'], IconName> = { layer: 'layers', scene: 'film', composition: 'clapperboard', asset: 'shapes', file: 'sticky-note' };
export function unitName(u: Unit) {
  if (u.kind === 'layer') return u.layer!;
  if (u.kind === 'scene') return `场景 ${u.scene}`;
  if (u.kind === 'composition') return `${u.composition} 整体设置`;
  if (u.kind === 'asset') return u.asset!;
  return u.file.replace(/^.*\//, '');
}
/** A field by its own name: /scenes/a/layers/b/props/fontSize → props.fontSize. */
export function leaf(path: string) {
  const parts = path.split('/').filter(Boolean);
  const i = parts.findIndex((x) => ['props', 'anim', 'meta', 'motion', 'preview', 'camera'].includes(x));
  return i < 0 ? (parts.at(-1) ?? '/') : parts.slice(i).join('.');
}
/** What it did, in a few words: 新增 / 删除 / 改了 3 处 (props.fontSize). */
export function unitWhat(u: Unit) {
  if (u.status === 'added') return '新增';
  if (u.status === 'removed') return '删除';
  const names = u.fields.map((f) => leaf(f.path));
  return `改了 ${names.slice(0, 2).join('、')}${names.length > 2 ? ` 等 ${names.length} 处` : ''}`;
}
/** Where it stands: kept, taken back, changed again since, or waiting for a look. */
export function unitState(u: Unit): { label: string; tone: 'good' | 'bad' | 'neutral' | 'primary'; icon: IconName } | null {
  if (u.decision === 'rolled_back' || u.now === 'before') return { label: u.note ? '已退回并说明' : '已回滚', tone: 'bad', icon: 'undo-2' };
  if (u.decision === 'accepted') return { label: '已接受', tone: 'good', icon: 'check' };
  if (u.now === 'moved') return { label: '之后又改过', tone: 'neutral', icon: 'clock' };
  return null;
}
const pending = (u: Unit) => !u.decision && u.now === 'after';

// ---- the compare tab: a change before and after, on the composition (or asset) an element is in
export type CompareTarget = { from: string; to: string; title: string; unit?: Unit; composition?: string; asset?: string };
/** The element the compare tab looks at (solo it, or see it in the whole frame). */
export const focused = signal<string | null>(null);
/** Opens a change before and after in the preview, on one element when given: at the moment it has come in. */
export function openCompare(c: CompareTarget) {
  const u = c.unit;
  // an asset, the taste or a translation is seen in the composition open now (alone too, for an asset)
  const composition = c.composition ?? u?.composition ?? (current() || undefined);
  const asset = c.asset ?? u?.asset;
  const on = composition ?? asset ?? '';
  openTab({ kind: 'compare', name: `${c.from}..${c.to}:${on}`, compare: { from: c.from, to: c.to, title: c.title, composition, asset } });
  focused.set(u?.id ?? null);
  if (u?.at !== undefined) {
    playing.set(false);
    playhead.set(u.at);
  }
  const ready = changes()[keyOf(c.from, c.to)];
  const load = ready ? Promise.resolve(ready) : loadChanges(c.from, c.to);
  // opened on a whole step (from the history): look at the first element it changed, where it is
  if (!u)
    void load.then((all) => {
      const first = all?.units.find((x) => x.at !== undefined && (!composition || x.composition === composition)) ?? all?.units[0];
      if (!first || focused()) return;
      focused.set(first.id);
      if (first.at !== undefined) {
        playing.set(false);
        playhead.set(first.at);
      }
    });
}

/** An error's own words, out of the server's JSON when it came wrapped in it. */
const why = (e: string) => {
  try {
    return (JSON.parse(e) as { error?: string }).error ?? e;
  } catch {
    return e;
  }
};

async function after(from: string, to: string) {
  revision.update((n) => n + 1);
  await Promise.all([loadChanges(from, to), refresh(), loadVersions()]);
}
export async function accept(from: string, to: string, units: Unit[]) {
  await op('review_change', { from, to, units: units.map((u) => u.id), decision: 'accept' });
  await loadChanges(from, to);
}
export async function rollback(from: string, to: string, units: Unit[], feedback?: string) {
  const r = await op<{ notes: Record<string, string> }>('review_change', {
    from,
    to,
    units: units.map((u) => u.id),
    decision: 'rollback',
    ...(feedback ? { feedback } : {}),
  });
  await after(from, to);
  const names = units.map(unitName).join('、');
  if (!feedback) return tell(`回滚了 ${names}`);
  // the reason goes to the agent with the notes it became, so it tries again from them
  for (const u of units) {
    const id = r.notes[u.id];
    if (id && u.composition) mention({ kind: 'note', id, composition: u.composition, label: `反馈 ${unitName(u)}` });
  }
  error.set('');
  await send(`我把 ${names} 退回了：${feedback}\n请按这条反馈重新改它，其他的保持不变。`);
  // the reason is kept as a note either way; say plainly when the agent did not get it
  if (error()) tell(`退回了 ${names}，原因记成了批注，但没能发给 Agent：${why(error())}`);
  else tell(`退回了 ${names}，已经告诉 Agent`);
}

/** Keep / take back / take back and say why, for one element. */
export function UnitActions(props: { from: string; to: string; u: Unit; onFeedback: () => void; where?: 'card' | 'focus' }) {
  // the same element has buttons in the reply's card and in the compare tab: each place its own ids
  const id = (what: string) => `${props.where === 'focus' ? 'focus-' : ''}${what}-${props.u.id}`;
  return (
    <View class="flex-row items-center">
      <If when={!(props.u.decision === 'accepted') && props.u.now !== 'before'}>
        <IconButton
          icon="check"
          label={`接受 ${unitName(props.u)}`}
          size="sm"
          onPress={() => void accept(props.from, props.to, [props.u])}
          testID={id('accept')}
        />
      </If>
      <If when={props.u.now !== 'before'}>
        <IconButton
          icon="undo-2"
          label={`回滚 ${unitName(props.u)}`}
          size="sm"
          onPress={() => void rollback(props.from, props.to, [props.u])}
          testID={id('rollback')}
        />
        <IconButton icon="thumbs-down" label={`退回 ${unitName(props.u)} 并说明`} size="sm" onPress={props.onFeedback} testID={id('reject')} />
      </If>
    </View>
  );
}

/** Why it is taken back, written where the element is; sent, it is taken back and the agent hears why. */
export function FeedbackField(props: { from: string; to: string; units: Unit[]; onDone: () => void }) {
  const text = signal('');
  const go = async () => {
    const t = text().trim();
    if (!t) return;
    props.onDone();
    await rollback(props.from, props.to, props.units, t);
  };
  return (
    <View class="flex-row items-end gap-(--space-2)">
      <View class="flex-1">
        <TextField
          value={text()}
          onChange={text.set}
          onSubmit={() => void go()}
          autoFocus
          label="为什么退回"
          placeholder="说说哪里不对，Agent 会照着重改"
          testID="reject-reason"
        />
      </View>
      <Button label="退回" size="sm" variant="tonal" onPress={() => void go()} testID="reject-send" />
    </View>
  );
}

function Row(props: { from: string; to: string; u: Unit; title: string }) {
  const u = props.u;
  const writing = signal(false);
  const state = () => unitState(props.u);
  return (
    <View class="gap-(--space-2)" testID={`unit-${u.id}`}>
      <View class={`flex-row items-center gap-(--space-1) rounded-(--radius-sm) ${pending(u) ? '' : 'opacity-80'}`}>
        <Press
          onPress={() => openCompare({ from: props.from, to: props.to, title: props.title, unit: u })}
          accessibilityLabel={`对比 ${unitName(u)} 改动前后`}
          class="flex-1 flex-row items-center gap-(--space-2) rounded-(--radius-sm) px-(--space-2) py-(--space-1) hover:bg-accent"
          testID={`compare-${u.id}`}
        >
          <Icon name={KIND_ICON[u.kind]} size={16} tone={u.status === 'added' ? 'good-foreground' : u.status === 'removed' ? 'destructive' : 'primary'} />
          <View class="flex-1 gap-0">
            <Text class="truncate text-(length:--type-body-small) leading-(--type-body-small-line) font-medium text-foreground">{unitName(u)}</Text>
            <Text class="truncate text-(length:--type-label-small) leading-(--type-label-small-line) text-muted-foreground">
              {[u.scene && u.kind === 'layer' ? u.scene : '', unitWhat(u)].filter(Boolean).join(' · ')}
            </Text>
          </View>
          {state() ? <Chip label={state()!.label} icon={state()!.icon} tone={state()!.tone} size="sm" /> : null}
        </Press>
        <UnitActions from={props.from} to={props.to} u={u} onFeedback={() => writing.set(!writing())} />
      </View>
      <If when={writing()}>
        <FeedbackField from={props.from} to={props.to} units={[u]} onDone={() => writing.set(false)} />
      </If>
    </View>
  );
}

/** The last change a reply made: its id, or null when it changed nothing. */
const lastOf = (m: Message) => versions().find((c) => c.author.by?.message === m.id)?.id ?? null;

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
  const title = `${m.text.replace(/\s+/g, ' ').slice(0, 16) || 'Agent 的改动'}${m.text.length > 16 ? '…' : ''}`;
  return (
    <If when={units().length}>
      <View class="w-full gap-(--space-2) rounded-(--radius-lg) bg-surface-container-low px-(--space-3) py-(--space-2)" testID={`turn-changes-${m.id}`}>
        <View class="flex-row items-center gap-(--space-2)">
          <Press
            onPress={() => open.set(!open())}
            accessibilityLabel={open() ? '收起这次的改动' : '展开这次的改动'}
            class="flex-1 flex-row items-center gap-(--space-2) py-(--space-1)"
          >
            <Icon name={open() ? 'chevron-down' : 'chevron-right'} size={16} tone="muted-foreground" />
            <Text class="tabular-nums text-(length:--type-body-small) leading-(--type-body-small-line) font-medium text-foreground">{`改了 ${units().length} 个元素`}</Text>
            <Text class="tabular-nums text-(length:--type-label-small) leading-(--type-label-small-line) text-muted-foreground">
              {waiting().length ? `${waiting().length} 个待看` : '都看过了'}
            </Text>
          </Press>
          <Button
            label="对比"
            icon="git-compare"
            variant="text"
            size="sm"
            onPress={() => openCompare({ from: m.checkpoint!, to: to()!, title, unit: units()[0] })}
            testID={`compare-turn-${m.id}`}
          />
          <If when={waiting().length > 1}>
            <Button
              label="全部接受"
              icon="check-check"
              variant="tonal"
              size="sm"
              onPress={() => void accept(m.checkpoint!, to()!, waiting())}
              testID={`accept-all-${m.id}`}
            />
          </If>
        </View>
        <If when={open()}>
          <View class="gap-(--space-1)">
            {units().map((u) => (
              <Row from={m.checkpoint!} to={to()!} u={u} title={title} />
            ))}
          </View>
        </If>
      </View>
    </If>
  );
}
