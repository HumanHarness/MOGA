// A copy taken from another project says so, and that changing it changes only this project's copy (the default).
// 也改原件 writes it back over the original there, after one confirmation, as a version the original project keeps.
import { computed, Text, View } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { rpc } from '../api';
import { here, scoped } from '../scope';
import { asset, composition, refresh, timeline } from '../store';
import { Button } from '../ui/button';
import { Icon } from '../ui/icon';

const state = scoped<{ of: string; confirming: boolean; wrote: string }>({ of: '', confirming: false, wrote: '' });
const key = () => `${composition()}|${asset()}`;

export function CopyNote() {
  const from = computed(() => timeline()?.from ?? null);
  const where = () => from()?.projectName ?? tr('common.another_project');
  const current = () => (state().of === key() ? state() : { of: key(), confirming: false, wrote: '' });
  const confirming = () => current().confirming;
  const wrote = () => current().wrote;
  const setConfirming = (v: boolean) => state.set({ ...current(), of: key(), confirming: v });
  const write = async () => {
    const w = here();
    const of = key();
    const kind = composition() ? 'composition' : 'asset';
    await rpc('update_original', { kind, name: composition() || asset() }, w);
    await w.run(() => {
      state.set({ of, confirming: false, wrote: tr('preview.wrote_back', { where: where() }) });
      return refresh();
    });
  };
  return (
    <If when={from()}>
      <View
        class="mx-(--space-7) mb-(--space-2) flex-row flex-wrap items-center gap-(--space-3) rounded-(--radius-lg) bg-secondary-container px-(--space-4) py-(--space-2)"
        testID="copy-note"
      >
        <Icon name="folder-input" size={16} tone="on-secondary-container" />
        <Text class="flex-1 text-(length:--type-body-small) leading-(--type-body-small-line) text-on-secondary-container">
          {wrote() || (confirming() ? tr('preview.write_back_confirm', { where: where(), name: from()!.name }) : tr('preview.copied_from', { where: where() }))}
        </Text>
        <If when={!wrote()}>
          <If
            when={confirming()}
            else={<Button label={tr('preview.update_original')} variant="text" size="sm" onPress={() => setConfirming(true)} testID="update-original" />}
          >
            <Button label={tr('common.cancel')} variant="text" size="sm" onPress={() => setConfirming(false)} testID="update-original-cancel" />
            <Button label={tr('preview.write_back')} variant="tonal" size="sm" onPress={() => void write()} testID="update-original-confirm" />
          </If>
        </If>
      </View>
    </If>
  );
}
