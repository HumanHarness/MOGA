// A media preview has no editable timeline. Navigate to the exact placement before offering its properties.
import { computed, List, signal, Text, View } from 'nsh';
import { Button as Press } from 'nsh/base';
import { t as tr } from 'nsh/i18n';
import type { SourceUse } from '../../core/operation-rpc.ts';
import { rpc } from '../api';
import { here } from '../scope';
import { mediaFile, reference, revision, openTab, selection, info } from '../store';
import { Icon } from '../ui/icon';
import { compositionIcon } from './labels';
import { iconsOnly } from './tab-layout';
import { adjustable, focusValues, inlinePick, toggleValues, valuesOpen } from './adjusted';
import { openElement } from './open-element';
import { whenTsxReady } from './tsx-open';
import { pickTsx } from './tsx-picked';
import { locate } from './tsx-nodes';
import { reveal } from './tsx-opened';

const source = () => mediaFile() || reference();
export const sourceShown = () => !iconsOnly() && !!source();
function visit(use: SourceUse) {
  if (use.composition.endsWith('.tsx')) {
    openTab({ kind: 'tsx', name: use.composition });
    whenTsxReady(use.composition, () => {
      const { element: layer, node } = use;
      locate(layer);
      reveal(layer, node, true);
      pickTsx(node ? { kind: 'node', layer, node } : { kind: 'layer', layer });
    });
    return;
  }
  openElement({
    composition: use.composition,
    id: use.element,
    done: () => {
      const row = adjustable();
      if (row?.layer !== use.element || row.composition !== use.composition) return;
      if (!valuesOpen(row)) toggleValues(row);
      focusValues(row);
      inlinePick.set(selection());
    },
  });
}
const nameOf = (file: string) => file.replace(/^compositions\//, '').replace(/\.tsx$/, '');
function title(file: string) {
  const name = nameOf(file);
  return info()?.compositions.find((c) => c.name === name)?.title || name;
}
export function SourceUses() {
  const w = here();
  const query = computed(() => {
    const file = source();
    revision();
    const rows = signal<SourceUse[] | null>(null);
    const error = signal('');
    if (file)
      void rpc('source_uses', { path: file }, w).then(
        (result) => w.run(() => rows.set(result)),
        (e: Error) => w.run(() => error.set(e.message)),
      );
    return { rows, error };
  });
  const rows = () => query().rows();
  return (
    <View testID="source-uses" class="min-h-0 flex-1 gap-(--space-1)">
      <Text class="tabular-nums px-(--space-2) text-(length:--type-label-medium) text-muted-foreground">
        {rows() ? tr('preview.source_uses', { n: rows()!.length }) : query().error() || tr('common.loading')}
      </Text>
      <List each={rows() ?? []} estimatedItemSize={48} keyExtractor={(r: SourceUse) => JSON.stringify(r)} class="flex-1 min-h-0">
        {(use: () => SourceUse) => (
          <Press
            testID={'source-use-' + use().composition + '-' + use().element + (use().node ? '-' + use().node : '')}
            onPress={() => visit(use())}
            class="h-12 flex-row items-center px-(--space-2) gap-(--space-2) hover:bg-accent rounded-(--radius-lg)"
          >
            <Icon name={compositionIcon(nameOf(use().composition))} size={16} tone="muted-foreground" />
            <View class="flex-1 min-w-0">
              <Text class="truncate text-(length:--type-body-small) text-foreground">{title(use().composition)}</Text>
              <Text class="truncate text-(length:--type-label-medium) text-muted-foreground">{[use().element, use().node].filter(Boolean).join(' · ')}</Text>
            </View>
            <Icon name="chevron-right" size={16} tone="muted-foreground" />
          </Press>
        )}
      </List>
    </View>
  );
}
