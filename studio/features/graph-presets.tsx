// A layer's graph saved as a preset and applied to another layer, from the graph view's crumb row (graph-view.md
// "Presets"; tsx-format.md#presets; issue 1248): save_preset writes the layer (or only its effects) as
// presets/<name>.layer.tsx; list_presets says, for the layer shown, whether each preset fits and which nodes each of its
// ports could take; apply_preset writes it into the layer, each port bound to the node chosen (the first that fits,
// until another is pressed), and the ids it had to write anew are said. The file is read again after either.
import { cleanup, signal, Text, View } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { isPicture, type TsxEl } from '../../core/tsx-tree.ts';
import { op } from '../api';
import { scoped } from '../scope';
import { Button, IconButton } from '../ui/button';
import { TextField } from '../ui/field';
import { listPresets, nameOf, presetList, presetPath, titleOf, type Fits, type Preset } from './presets';
import { exportPreset } from './save-preset';
import { tsxEvent, tsxState } from './tsx-open';

/** The presets row is open under the crumbs. */
export const presetsOpen = scoped(false);

const LABEL = 'text-(length:--type-label-medium) leading-(--type-label-medium-line)';
const SMALL = 'text-(length:--type-body-small) leading-(--type-body-small-line)';
const why = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** The node each port takes: the one pressed, else the first that fits. */
export function bindOf(fits: Fits | undefined, chosen: Record<string, string>): Record<string, string> {
  if (!fits || 'why' in fits) return {};
  return Object.fromEntries(
    Object.entries(fits.ports).flatMap(([port, p]) => {
      const c = chosen[port] && p.candidates.includes(chosen[port]!) ? chosen[port]! : p.candidates[0];
      return p.type === 'Pixel' || !c ? [] : [[port, c]];
    }),
  );
}

/** The presets of one layer, whose list says which fit it: another layer has a row of its own. */
export function PresetsRow(props: { layer: TsxEl }) {
  const said = signal<string | null>(null);
  const name = signal('');
  const effects = signal(false);
  const chosen = signal<Record<string, Record<string, string>>>({});
  const path = () => tsxState().path!;
  const { id } = props.layer;
  const load = () => listPresets(path(), props.layer.id);
  const rows = () => presetList()?.rows;
  void load();
  // the row of the next layer may be there already, with its own list
  cleanup(() => presetList()?.layer === id && presetList.set(null));
  const taken = () => rows()?.some((r) => r.path === presetPath(name().trim())) ?? false;
  const save = () => {
    const n = name().trim();
    if (!n) return;
    void op<{ path: string }>('save_preset', { path: path(), layer: props.layer.id, name: n, effects: effects(), replace: taken() }).then(
      (r) => {
        said.set(tr('graph.preset_saved', { path: r.path }));
        void load();
      },
      (e) => said.set(why(e)),
    );
  };
  const apply = (r: Preset) =>
    void op<{ renamed?: Record<string, string> }>('apply_preset', {
      path: path(),
      layer: props.layer.id,
      preset: r.path,
      bind: bindOf(r.fits, chosen()[r.path] ?? {}),
    }).then(
      (a) => {
        tsxEvent({ type: 'reread' });
        const re = Object.entries(a.renamed ?? {}).map(([was, now]) => `${was} → ${now}`);
        said.set(
          re.length ? tr('graph.preset_applied_renamed', { name: nameOf(r.path), ids: re.join(', ') }) : tr('graph.preset_applied', { name: nameOf(r.path) }),
        );
        void load();
      },
      (e) => said.set(why(e)),
    );
  return (
    <View class="gap-(--space-2) px-(--space-3) pb-(--space-2)" testID="graph-presets">
      <View class="flex-row items-center gap-(--space-2)">
        <View class="w-64">
          <TextField
            value={name()}
            onChange={(v) => name.set(v)}
            onSubmit={save}
            label={tr('graph.preset_name')}
            placeholder={tr('graph.preset_name')}
            testID="graph-preset-name"
          />
        </View>
        <If when={!isPicture(props.layer)}>
          <Button
            size="sm"
            variant={effects() ? 'tonal' : 'text'}
            icon={effects() ? 'check' : 'sparkles'}
            label={tr('graph.preset_effects')}
            onPress={() => effects.set(!effects())}
            testID={`graph-preset-effects${effects() ? '-on' : ''}`}
          />
        </If>
        <Button
          size="sm"
          variant="filled"
          icon="save"
          label={taken() ? tr('graph.preset_replace') : tr('graph.preset_save')}
          disabled={!name().trim()}
          onPress={save}
          testID="graph-preset-save"
        />
      </View>
      <If when={said() ?? presetList()?.error}>
        <Text class={`${SMALL} text-muted-foreground`} testID="graph-preset-said">
          {said() ?? presetList()?.error}
        </Text>
      </If>
      <If when={rows() && !rows()!.length}>
        <Text class={`${SMALL} text-muted-foreground`}>{tr('graph.preset_none')}</Text>
      </If>
      <Each of={rows() ?? []} key={(r) => r.path}>
        {(r) => {
          const f = () => r().fits;
          const fits = () => !!f() && !('why' in f()!) && (f() as { fits: boolean }).fits;
          const ports = () => (f() && !('why' in f()!) ? Object.entries((f() as Extract<Fits, { fits: boolean }>).ports) : []);
          const bound = () => bindOf(f(), chosen()[r().path] ?? {});
          return (
            <View class="gap-(--space-1) rounded-(--radius) bg-surface-container-high p-(--space-2)" testID={`graph-preset-${nameOf(r().path)}`}>
              <View class="flex-row items-center gap-(--space-2)">
                <Text class={`flex-1 truncate ${LABEL} font-medium text-foreground`}>{titleOf(r().path)}</Text>
                <Text class={`${SMALL} text-muted-foreground`}>
                  {r().ports
                    ? Object.entries(r().ports!)
                        .map(([p, t]) => `${p}: ${t}`)
                        .join(' · ') || tr('graph.preset_takes_none')
                    : (r().why ?? '')}
                </Text>
                <IconButton
                  size="sm"
                  icon="download"
                  label={tr('graph.preset_export')}
                  onPress={() => void exportPreset({ preset: r().path })}
                  testID={`graph-preset-export-${nameOf(r().path)}`}
                />
                <Button
                  size="sm"
                  variant="tonal"
                  label={tr('graph.preset_apply')}
                  disabled={!fits()}
                  onPress={() => apply(r())}
                  testID={`graph-preset-apply-${nameOf(r().path)}${fits() ? '' : '-off'}`}
                />
              </View>
              <If when={!fits()}>
                <Text class={`${SMALL} text-muted-foreground`}>
                  {f() && 'why' in f()! ? (f() as { why: string }).why : r().problems.join('; ') || tr('graph.preset_no_fit', { layer: props.layer.id })}
                </Text>
              </If>
              <Each of={ports().filter(([, p]) => p.type !== 'Pixel')} key={([port]) => port}>
                {(p) => (
                  <View class="flex-row flex-wrap items-center gap-(--space-1)">
                    <Text class={`${SMALL} text-muted-foreground`}>{p()[0]}</Text>
                    <Each of={p()[1].candidates} key={(c) => c}>
                      {(c) => (
                        <Button
                          size="sm"
                          variant={bound()[p()[0]] === c() ? 'tonal' : 'text'}
                          label={c()}
                          onPress={() => chosen.set({ ...chosen(), [r().path]: { ...chosen()[r().path], [p()[0]]: c() } })}
                          testID={`graph-preset-bind-${nameOf(r().path)}-${p()[0]}-${c()}`}
                        />
                      )}
                    </Each>
                  </View>
                )}
              </Each>
            </View>
          );
        }}
      </Each>
    </View>
  );
}

/** The crumb row's button that opens the presets row. */
export function PresetsButton() {
  return (
    <IconButton
      size="sm"
      icon="bookmark"
      selected={presetsOpen()}
      label={tr('graph.presets')}
      onPress={() => presetsOpen.set(!presetsOpen())}
      testID={`graph-presets-${presetsOpen() ? 'on' : 'off'}`}
    />
  );
}
