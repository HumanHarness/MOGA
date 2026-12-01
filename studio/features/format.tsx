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

const SIZES = [
  { value: '1920x1080', label: '横屏 1920×1080' },
  { value: '1080x1920', label: '竖屏 1080×1920' },
  { value: '1080x1080', label: '方形 1080×1080' },
  { value: '3840x2160', label: '4K 3840×2160' },
  { value: 'custom', label: '自定义' },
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
        tell(`新建了合成 ${name()}，${width}×${height} · ${fps()} fps`);
      } else {
        await op('set_format', { composition: composition(), width, height, fps: Number(fps()) });
        await refresh();
        tell(`${composition()} 现在是 ${width}×${height} · ${fps()} fps`);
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
      accessibilityLabel={formatDialog() === 'new' ? '新建合成' : '画幅和帧率'}
      style={{ width: 480 }}
      class="m-auto gap-(--space-5) rounded-(--radius-xl) bg-surface-container-high p-(--space-6) shadow-lg"
      backdropClass="absolute inset-0 bg-scrim/40"
      testID="format-dialog"
    >
      <Text class="text-(length:--type-title-large) leading-(--type-title-large-line) text-foreground">
        {formatDialog() === 'new' ? '新建合成' : `${composition()} 的画幅和帧率`}
      </Text>
      {formatDialog() === 'new' ? (
        <View class="gap-(--space-2)">
          <Text class={label}>名字</Text>
          <TextField value={name()} onChange={name.set} onSubmit={save} autoFocus label="合成的名字" placeholder="例如 launch-vertical" testID="format-name" />
        </View>
      ) : null}
      <View class="gap-(--space-2)">
        <Text class={label}>画幅</Text>
        <View class="flex-row flex-wrap gap-(--space-2)">
          {SIZES.map((s) => (
            <Chip label={s.label} selected={size() === s.value} onPress={() => size.set(s.value)} testID={`size-${s.value}`} />
          ))}
        </View>
        {size() === 'custom' ? (
          <View class="flex-row items-center gap-(--space-3)">
            <View class="flex-1">
              <TextField value={w()} onChange={w.set} label="宽（像素）" placeholder="宽" testID="format-width" />
            </View>
            <Text class="text-(length:--type-body-medium) leading-(--type-body-medium-line) text-muted-foreground">×</Text>
            <View class="flex-1">
              <TextField value={h()} onChange={h.set} label="高（像素）" placeholder="高" testID="format-height" />
            </View>
          </View>
        ) : null}
      </View>
      <View class="gap-(--space-2)">
        <Text class={label}>帧率</Text>
        <Segmented value={fps()} onChange={fps.set} items={RATES} />
        <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">
          预览按这个帧率一帧一帧走，导出也是这个帧率。时间按秒记，改帧率不会改变场景的长短。
        </Text>
      </View>
      {problem() ? <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-destructive">{problem()}</Text> : null}
      <View class="flex-row justify-end gap-(--space-2)">
        <Button label="取消" variant="text" onPress={() => formatDialog.set(null)} testID="format-cancel" />
        <Button label={formatDialog() === 'new' ? '新建' : '保存'} onPress={save} disabled={!valid()} testID="format-save" />
      </View>
    </Dialog>
  );
}
