// A layer's nodes as a preset, from the layer's own menu (layer-menu.ts, issue 2978): 存成预设… writes it into the
// project (save_preset), 导出预设… writes it as a file for another project (pack_preset). One dialog asks what both need:
// its name, and whether it takes the whole node graph or, when the layer has effects, those alone. Beside 导出图层…, it
// says which is which: a layer is placed in a composition, a preset is applied to a layer.
import { Scroll, Text, View } from 'nsh';
import { Dialog } from 'nsh/base';
import { t as tr } from 'nsh/i18n';
import { isEffect } from '../../core/node-edits.ts';
import { isPicture, type TsxEl } from '../../core/tsx-tree.ts';
import type { RpcInput } from '../../core/operation-rpc.ts';
import { op, rpc, stillInProject } from '../api';
import { here, scoped } from '../scope';
import { tellError } from '../store';
import { Button } from '../ui/button';
import { dialogBox } from '../ui/dialog';
import { TextField } from '../ui/field';
import { Segmented } from '../ui/tabs';
import { Labeled } from './account';
import { errorWords } from './error-words';
import { deliverExport, exportSuccess } from './export-delivery';
import { exportDestination } from './folder';
import { PRESET_NAME, presetPath, presetsChanged } from './presets';
import { editsAnswered } from './tsx-open';

/** A preset written as a file where the person chooses. True once it is there; false when they chose nowhere or the
 * window went to another project meanwhile, or it was refused, which is said. */
export async function exportPreset(from: Omit<RpcInput<'pack_preset'>, 'to'>): Promise<boolean> {
  const w = here();
  const current = stillInProject(w);
  try {
    const dest = await exportDestination();
    if (!dest || !current()) return false;
    const { file } = await rpc('pack_preset', { ...from, ...dest }, w);
    await w.run(() => deliverExport(file));
    return true;
  } catch (e) {
    w.run(() => tellError(errorWords(e), e));
    return false;
  }
}

type Draft = { path: string; layer: string; asks: boolean; to: 'save' | 'export'; current: () => boolean };
const dialog = scoped<Draft | null>(null);
const name = scoped('');
const takes = scoped<'graph' | 'effects'>('graph');
const taken = scoped<string[]>([]);
const busy = scoped(false);
const error = scoped('');

/** Dismissed when its window goes to another project. */
const shown = () => !!dialog()?.current();
const named = () => PRESET_NAME.test(name().trim());
const replacing = () => dialog()?.to === 'save' && taken().includes(presetPath(name().trim()));

/** Opens the dialog on a layer with nodes of the composition at `path`. */
export function openSavePreset(path: string, layer: TsxEl, to: Draft['to']) {
  const w = here();
  const d: Draft = { path, layer: layer.id, asks: !isPicture(layer) && layer.children.some(isEffect), to, current: stillInProject(w) };
  name.set(layer.id.replace(/[^\w-]+/g, '-').replace(/^[-_]+|-+$/g, '') || 'preset');
  // a video's or an image's effects are all it has to give
  takes.set(isPicture(layer) ? 'effects' : 'graph');
  taken.set([]);
  error.set('');
  busy.set(false);
  dialog.set(d);
  // only to say 替换预设 on the button: without it, saving over one is refused and says so
  if (to === 'save')
    op<{ presets: { path: string }[] }>('list_presets', {}, w).then(
      (r) => dialog.of(w)() === d && taken.of(w).set(r.presets.map((p) => p.path)),
      (e) => dialog.of(w)() === d && error.of(w).set(errorWords(e)),
    );
}

async function done() {
  const w = here();
  const d = dialog();
  if (!d?.current() || busy() || !named()) return;
  const from = { path: d.path, layer: d.layer, name: name().trim(), effects: takes() === 'effects' };
  busy.set(true);
  error.set('');
  try {
    await editsAnswered(w);
    if (!d.current()) return;
    if (d.to === 'export') {
      if (!(await exportPreset(from))) return;
    } else {
      const { path } = await op<{ path: string }>('save_preset', { ...from, replace: replacing() }, w);
      if (!d.current()) return;
      w.run(() => exportSuccess.set({ text: tr('graph.preset_saved', { path }) }));
      presetsChanged(w);
    }
    if (dialog.of(w)() === d) dialog.of(w).set(null);
  } catch (e) {
    if (dialog.of(w)() === d) error.of(w).set(errorWords(e));
  } finally {
    if (dialog.of(w)() === d) busy.of(w).set(false);
  }
}

export function SavePresetDialog() {
  const title = () => tr(dialog()?.to === 'export' ? 'graph.preset_export_title' : 'graph.preset_save_title', { layer: dialog()?.layer ?? '' });
  const action = () => tr(dialog()?.to === 'export' ? 'graph.preset_export' : replacing() ? 'graph.preset_replace' : 'graph.preset_save');
  return (
    <Dialog
      open={shown()}
      onOpenChange={({ open }) => !open && dialog.set(null)}
      accessibilityLabel={title()}
      style={dialogBox(440)}
      class="m-auto gap-(--space-4) rounded-(--radius-xl) bg-surface-container-high p-(--space-6) shadow-lg"
      backdropClass="absolute inset-0 bg-scrim/40"
      testID="preset-dialog"
    >
      <Text class="text-(length:--type-title-large) leading-(--type-title-large-line) text-foreground">{title()}</Text>
      <Scroll class="shrink" contentClass="gap-(--space-4)">
        <Text class="text-(length:--type-body-medium) leading-(--type-body-medium-line) text-muted-foreground">{tr('graph.preset_about')}</Text>
        <Labeled label={tr('graph.preset_name')}>
          <TextField
            value={name()}
            onChange={name.set}
            onSubmit={() => void done()}
            label={tr('graph.preset_name')}
            autoFocus
            selectTextOnFocus
            testID="preset-name"
          />
        </Labeled>
        <If when={dialog()?.asks}>
          <Segmented
            value={takes()}
            items={[
              { value: 'graph', label: tr('graph.preset_whole') },
              { value: 'effects', label: tr('graph.preset_effects') },
            ]}
            onChange={takes.set}
            testID="preset-takes"
          />
        </If>
        <If when={error()}>
          <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-destructive" testID="preset-error">
            {error()}
          </Text>
        </If>
      </Scroll>
      <View class="flex-row justify-end gap-(--space-2)">
        <Button label={tr('common.cancel')} variant="text" onPress={() => dialog.set(null)} testID="preset-cancel" />
        <Button label={action()} variant="filled" disabled={!named() || busy()} onPress={() => void done()} testID="preset-done" />
      </View>
    </Dialog>
  );
}
