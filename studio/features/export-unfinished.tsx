// 未完成的导出 in the Exports panel (export-pane.tsx): videos of this project whose export was cut off (MOGA quit or
// crashed, the power went, the disk filled, a person stopped it), with how much of each is made. 继续导出 makes only the
// rest; one whose composition has changed since is finished as it was then or started over, a person's choice; 放弃
// removes what it had made. Nothing goes on by itself. What is kept, and when it can go on: ops/export-run.ts.
import { Text, View } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { afterYes } from '../ui/ask';
import { Button, IconButton } from '../ui/button';
import { bytes } from './cloud';
import type { UnfinishedExport } from '../../core/render-rpc.ts';
import { readUnfinished, unfinished } from './export-kept';
import { active, pct, queue, resume, retry, type Entry } from './export';

/** Whether an entry of the list asked for this export: the same render call, however it was run. */
const asked = (u: UnfinishedExport, e: Entry) => {
  const { background: _b, absolute_out: _a, unfinished: _u, ...input } = e.input;
  const was = u.input as Record<string, unknown>;
  return !e.soundInput && Object.entries(input).every(([k, v]) => JSON.stringify(v) === JSON.stringify(was[k]));
};
/** The last entry that asked for it, when it was asked for since MOGA opened. */
const entryOf = (u: UnfinishedExport) => queue().findLast((e) => asked(u, e));
/** Exports the list shows as unfinished: not one that is going on, waits to, or was just finished. */
export const cutOff = () =>
  unfinished().filter((u) => {
    const e = entryOf(u);
    return !e || (!active(e) && e.status !== 'done');
  });
/** An ended entry whose export is in the list above it instead. */
export const isUnfinished = (e: Entry) => e.status !== 'done' && unfinished().some((u) => asked(u, e));

/** One of them: its file, how far it got or why it cannot simply go on, and what a person can do about it. */
export function UnfinishedRow(props: { u: UnfinishedExport }) {
  const u = () => props.u;
  const entry = () => entryOf(u());
  // said by the try before this one: the composition, a file it uses, or MOGA itself has changed since it began
  const code = () => (entry()?.status === 'failed' ? entry()!.code : undefined);
  const changed = () => code() === 'export/changed';
  const stuck = () => code() === 'export/inputs' || code() === 'export/engine';
  const goOn = (how?: 'continue' | 'restart') => {
    const e = entry();
    if (e) retry(e, how);
    else resume(u(), how);
  };
  const drop = afterYes({ title: tr('export.drop_ask'), body: tr('export.drop_body', { pct: String(pct(u())) }), action: tr('export.drop') }, () =>
    readUnfinished(u().id),
  );
  const id = () => u().id;
  return (
    <View class="flex-row items-start gap-(--space-4) rounded-(--radius-lg) px-(--space-3) py-(--space-2) hover:bg-accent" testID={`export-unfinished-${id()}`}>
      <View class="h-9 w-16 shrink-0 items-center justify-center rounded-(--radius-sm) bg-surface-container-highest">
        <Text class="tabular-nums text-(length:--type-label-medium) leading-(--type-label-medium-line) font-semibold text-foreground">{`${pct(u())}%`}</Text>
      </View>
      <View class="flex-1 gap-(--space-1)">
        <Text class="truncate text-(length:--type-body-medium) leading-(--type-body-medium-line) font-medium text-foreground">
          {u().out.split(/[\\/]/).pop()}
        </Text>
        <Text
          class={`tabular-nums text-(length:--type-body-small) leading-(--type-body-small-line) ${code() ? 'text-destructive' : 'text-muted-foreground'}`}
          testID={`export-unfinished-line-${id()}`}
        >
          {entry()?.status === 'failed' && entry()!.error
            ? entry()!.error
            : tr('export.kept', { done: String(u().done), total: String(u().total), size: bytes(u().bytes) })}
        </Text>
        <View class="flex-row flex-wrap gap-(--space-2) pt-(--space-1)">
          <If when={!stuck()}>
            <Button
              label={tr(changed() ? 'export.continue_as_was' : 'export.continue')}
              variant="tonal"
              size="sm"
              onPress={() => goOn(changed() ? 'continue' : undefined)}
              testID={`export-continue-${id()}`}
            />
          </If>
          <If when={changed() || stuck()}>
            <Button
              label={tr('export.start_over')}
              variant={stuck() ? 'tonal' : 'text'}
              size="sm"
              onPress={() => goOn('restart')}
              testID={`export-restart-${id()}`}
            />
          </If>
        </View>
      </View>
      <IconButton icon="trash" label={tr('export.drop')} size="sm" onPress={drop} testID={`export-drop-${id()}`} />
    </View>
  );
}
