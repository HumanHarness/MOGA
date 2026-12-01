// A composition's format: its size and frame rate. Chosen when a composition is made (the tab bar's + → 新建合成) and
// changed from the chip in the preview's header. The frame rate is how the preview steps and what a render writes.
import { computed, signal, Text, View } from 'nsh';
import { Dialog } from 'nsh/base';
import { Button } from '../ui/button';
import { TextField } from '../ui/field';
import { Segmented } from '../ui/tabs';
import { Chip } from '../ui/chip';
import { op } from '../api';
import { composition, loadProject, openTab, refresh, tell, timeline } from '../store';
import { t as tr } from 'nsh/i18n';

const SIZES = [
  {
    value: '1920x1080',
    get label() {
      return tr('format.landscape');
    },
  },
  {
    value: '1080x1920',
    get label() {
      return tr('format.portrait');
    },
  },
  {
    value: '1080x1080',
    get label() {
      return tr('format.square');
    },
  },
  { value: '3840x2160', label: '4K 3840×2160' },
  {
    value: 'custom',
    get label() {
      return tr('format.custom');
    },
  },
];
const RATES = ['24', '25', '30', '50', '60'].map((v) => ({ value: v, label: `${v} fps` }));

/** null: closed; 'new': making a composition; 'edit': changing the open one's format. */
export const formatDialog = signal<'new' | 'edit' | null>(null);

const name = signal('');
const size = signal('1920x1080');
const w = signal('1920');
const h = signal('1080');
const fps = signal('30');
const problem = signal('');

export function openFormat(mode: 'new' | 'edit') {
  const tl = timeline();
  const cur = mode === 'edit' && tl ? `${tl.width}x${tl.height}` : '1920x1080';
  name.set('');
  size.set(SIZES.some((s) => s.value === cur) ? cur : 'custom');
  w.set(cur.split('x')[0]);
  h.set(cur.split('x')[1]);
  fps.set(mode === 'edit' && tl ? String(tl.fps) : '30');
  problem.set('');
  formatDialog.set(mode);
}

/** The open composition's format as a chip: 1920×1080 · 30 fps; pressing it changes it. */
export function FormatChip() {
  const tl = timeline;
  return <Chip label={`${tl()?.width}×${tl()?.height} · ${tl()?.fps} fps`} onPress={() => openFormat('edit')} testID="format-chip" />;
}

export function FormatDialog() {
  const sides = computed(() => (size() === 'custom' ? [Number(w()), Number(h())] : size().split('x').map(Number)));
  const valid = computed(() => {
    const [a, b] = sides();
    const okSide = (v: number) => Number.isInteger(v) && v >= 16 && v <= 7680 && v % 2 === 0;
    return (formatDialog() === 'edit' || /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(name())) && okSide(a) && okSide(b);
  });
  const save = async () => {
    if (!valid()) return;
    const [width, height] = sides();
    try {
      if (formatDialog() === 'new') {
        await op('new_composition', { name: name(), width, height, fps: Number(fps()) });
        await loadProject();
        openTab({ kind: 'composition', name: name() });
        tell(tr('format.created', { name: name(), size: `${width}×${height}`, fps: fps() }));
      } else {
        await op('set_format', { composition: composition(), width, height, fps: Number(fps()) });
        await refresh();
        tell(tr('format.changed', { name: composition(), size: `${width}×${height}`, fps: fps() }));
      }
      formatDialog.set(null);
    } catch (e) {
      problem.set((e as Error).message);
    }
  };
  const label = 'text-(length:--type-label-medium) leading-(--type-label-medium-line) font-medium text-muted-foreground';
  return (
    <Dialog
      open={!!formatDialog()}
      onOpenChange={({ open }) => !open && formatDialog.set(null)}
      accessibilityLabel={formatDialog() === 'new' ? tr('format.new') : tr('format.title')}
      style={{ width: 480 }}
      class="m-auto gap-(--space-5) rounded-(--radius-xl) bg-surface-container-high p-(--space-6) shadow-lg"
      backdropClass="absolute inset-0 bg-scrim/40"
      testID="format-dialog"
    >
      <Text class="text-(length:--type-title-large) leading-(--type-title-large-line) text-foreground">
        {formatDialog() === 'new' ? tr('format.new') : tr('format.title_of', { name: composition() })}
      </Text>
      {formatDialog() === 'new' ? (
        <View class="gap-(--space-2)">
          <Text class={label}>{tr('format.name')}</Text>
          <TextField
            value={name()}
            onChange={name.set}
            onSubmit={save}
            autoFocus
            label={tr('format.name_label')}
            placeholder={tr('format.name_placeholder')}
            testID="format-name"
          />
        </View>
      ) : null}
      <View class="gap-(--space-2)">
        <Text class={label}>{tr('format.size')}</Text>
        <View class="flex-row flex-wrap gap-(--space-2)">
          {SIZES.map((s) => (
            <Chip label={s.label} selected={size() === s.value} onPress={() => size.set(s.value)} testID={`size-${s.value}`} />
          ))}
        </View>
        {size() === 'custom' ? (
          <View class="flex-row items-center gap-(--space-3)">
            <View class="flex-1">
              <TextField value={w()} onChange={w.set} label={tr('format.width_label')} placeholder={tr('format.width')} testID="format-width" />
            </View>
            <Text class="text-(length:--type-body-medium) leading-(--type-body-medium-line) text-muted-foreground">×</Text>
            <View class="flex-1">
              <TextField value={h()} onChange={h.set} label={tr('format.height_label')} placeholder={tr('format.height')} testID="format-height" />
            </View>
          </View>
        ) : null}
      </View>
      <View class="gap-(--space-2)">
        <Text class={label}>{tr('format.fps')}</Text>
        <Segmented value={fps()} onChange={fps.set} items={RATES} />
        <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">{tr('format.fps_body')}</Text>
      </View>
      {problem() ? <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-destructive">{problem()}</Text> : null}
      <View class="flex-row justify-end gap-(--space-2)">
        <Button label={tr('common.cancel')} variant="text" onPress={() => formatDialog.set(null)} testID="format-cancel" />
        <Button label={formatDialog() === 'new' ? tr('format.create') : tr('format.save')} onPress={save} disabled={!valid()} testID="format-save" />
      </View>
    </Dialog>
  );
}
