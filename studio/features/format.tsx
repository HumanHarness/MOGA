// A composition's format: its size and frame rate. Chosen when a composition is made (the tab bar's + → 新建合成) and
// changed from the chip in the preview's header. Sizes come by shape (16:9, 9:16 for short video, 1:1, 4:5, 4:3) and
// resolution (720p to 4K), or any width × height; the frame rate is a common one or any from 1 to 120. The frame rate
// is how the preview steps and what a render writes. Its duration is seconds or whole frames ("1f": a one-frame
// composition, exported as a picture). Its background is transparent (the preview shows its own panel
// through; an MP4 shows black there) or any colour token or colour; a composition made before says none and paints the
// surface, shown as that token here.
import { computed, Scroll, Text, View } from 'nsh';
import { Dialog } from 'nsh/base';
import { Button } from '../ui/button';
import { TextField } from '../ui/field';
import { Segmented } from '../ui/tabs';
import { Chip } from '../ui/chip';
import { dialogBox } from '../ui/dialog';
import { rpc } from '../api';
import { activeTab, info, launching, loadProject, refresh, shownComposition, tell, tellError, timeline, timelineComposition, tsxOpen } from '../store';
import { t as tr } from 'nsh/i18n';
import { here, scoped } from '../scope';
import { openComposition } from './open-composition';
import { GuideLayer } from './guide';
import { valueOf } from '../../core/tsx-values.ts';
import { tsxFormat } from './tsx-open';
import { errorWords } from './error-words';
import type { RpcInput } from '../../core/operation-rpc.ts';
import { exactFps } from '../../core/rate.ts';

/** Shapes a composition can take; each offers its common sizes (short video is 9:16). */
type Shape = 'wide' | 'tall' | 'square' | 'feed' | 'classic' | 'custom';
const SHAPES: { value: Shape; ratio?: string; sizes: { w: number; h: number; name: string }[] }[] = [
  {
    value: 'wide',
    ratio: '16:9',
    sizes: [
      { w: 1280, h: 720, name: '720p' },
      { w: 1920, h: 1080, name: '1080p' },
      { w: 2560, h: 1440, name: '2K' },
      { w: 3840, h: 2160, name: '4K' },
    ],
  },
  {
    value: 'tall',
    ratio: '9:16',
    sizes: [
      { w: 1080, h: 1920, name: '1080p' },
      { w: 1440, h: 2560, name: '2K' },
      { w: 2160, h: 3840, name: '4K' },
    ],
  },
  {
    value: 'square',
    ratio: '1:1',
    sizes: [
      { w: 1080, h: 1080, name: '1080' },
      { w: 2160, h: 2160, name: '4K' },
    ],
  },
  {
    value: 'feed',
    ratio: '4:5',
    sizes: [
      { w: 1080, h: 1350, name: '1080' },
      { w: 2160, h: 2700, name: '4K' },
    ],
  },
  {
    value: 'classic',
    ratio: '4:3',
    sizes: [
      { w: 1440, h: 1080, name: '1080' },
      { w: 2880, h: 2160, name: '4K' },
    ],
  },
  { value: 'custom', sizes: [] },
];
const RATE_VALUES = ['24', '25', '30', '50', '60'];
/** What a composition paints behind its elements (core/ground.ts): nothing, or the surface when it names none. */
const CLEAR = 'transparent';
const OLD_GROUND = '{md.sys.color.surface}';
/** The fill colours offered first; any token or colour can be typed. */
const GROUNDS = ['surface', 'surface-container', 'surface-container-high', 'inverse-surface', 'primary-container'].map((k) => `{md.sys.color.${k}}`);
const DIALOG_WIDTH = 560;

const shapeOf = (wh: string): Shape => SHAPES.find((s) => s.sizes.some((z) => `${z.w}x${z.h}` === wh))?.value ?? 'custom';
const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a);
/** 1920×1080 → 16:9; a size with no short ratio shows its decimal one (2.39:1). */
function ratioOf(w: number, h: number) {
  if (!(w > 0 && h > 0)) return '';
  const g = gcd(w, h);
  return w / g <= 32 && h / g <= 32 ? `${w / g}:${h / g}` : `${(w / h).toFixed(2)}:1`;
}

/** null: closed; 'new': making a composition; 'edit': changing the open one's format. */
export const formatDialog = scoped<'new' | 'edit' | null>(null);

const name = scoped('');
const kind = scoped<NonNullable<RpcInput<'new_composition'>['timeline']>>('layers');
const shape = scoped<Shape>('wide');
const size = scoped('1920x1080');
const w = scoped('1920');
const h = scoped('1080');
const fps = scoped('30');
const ownFps = scoped('');
/** How long it lasts, as typed: seconds (5) or frames (1f); and what it said when the dialog opened (edit). */
const length = scoped('5');
const hadLength = scoped('5');
const LENGTH = /^\s*(\d+(?:\.\d+)?)\s*([fs]?)\s*$/;
/** The duration as new_composition and set_format take it, or null when it is not one. */
const lengthOf = (t: string): number | string | null => {
  const m = LENGTH.exec(t);
  if (!m || !(Number(m[1]) > 0)) return null;
  return m[2] === 'f' ? `${Math.round(Number(m[1]))}f` : Number(m[1]);
};
const problem = scoped('');
/** The background chosen, and the one the composition had (edit). */
const ground = scoped(CLEAR);
const hadGround = scoped(CLEAR);

export function openNewComposition() {
  if (!launching() && info() && !formatDialog()) openFormat('new');
}

export function openFormat(mode: 'new' | 'edit') {
  // a composition in TSX has no timeline read for it: its root says its format
  const tl = timeline() ?? tsxFormat();
  const cur = mode === 'edit' && tl ? `${tl.width}x${tl.height}` : '1920x1080';
  const rate = mode === 'edit' && tl ? String(tl.fps) : '30';
  name.set('');
  kind.set('layers');
  shape.set(shapeOf(cur));
  size.set(cur);
  w.set(cur.split('x')[0]);
  h.set(cur.split('x')[1]);
  fps.set(RATE_VALUES.includes(rate) ? rate : 'custom');
  ownFps.set(rate);
  // one frame reads as 1f, anything longer in seconds
  const was = mode === 'edit' && tl ? (Math.round(tl.duration * exactFps(tl.fps)) === 1 ? '1f' : String(+tl.duration.toFixed(3))) : '5';
  length.set(was);
  hadLength.set(was);
  problem.set('');
  ground.set(CLEAR);
  hadGround.set(CLEAR);
  formatDialog.set(mode);
  if (mode !== 'edit') return;
  // a composition in TSX says its background on its root, as written
  const root = activeTab()?.kind === 'tsx' ? tsxOpen()?.tree.root[0] : undefined;
  if (root) {
    const v = root.attrs.background === undefined ? null : valueOf(root.attrs.background);
    const bg = v?.kind === 'text' ? v.text : v?.kind === 'color' ? v.color : OLD_GROUND;
    return [ground, hadGround].forEach((x) => x.set(bg));
  }
  if (!shownComposition()) return;
  const win = here();
  void rpc('get_composition', { name: shownComposition() }, win).then(
    (d) => win.run(() => [ground, hadGround].forEach((x) => x.set(('meta' in d && d.meta?.background) || OLD_GROUND))),
    () => {},
  );
}

export function FormatDialog() {
  const sides = computed(() => (shape() === 'custom' ? [Number(w()), Number(h())] : size().split('x').map(Number)));
  const rate = computed(() => Number(fps() === 'custom' ? ownFps() : fps()));
  const valid = computed(() => {
    const [a, b] = sides();
    const okSide = (v: number) => Number.isInteger(v) && v >= 16 && v <= 7680 && v % 2 === 0;
    const okRate = rate() >= 1 && rate() <= 120;
    return (formatDialog() === 'edit' || /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(name())) && okSide(a) && okSide(b) && okRate && lengthOf(length()) !== null;
  });
  const pickShape = (v: Shape) => {
    shape.set(v);
    const first = SHAPES.find((s) => s.value === v)!.sizes;
    // the same resolution class in the new shape (1080p stays 1080p), else its first size
    const [cw, ch] = size().split('x').map(Number);
    const same = first.find((z) => Math.min(z.w, z.h) === Math.min(cw, ch)) ?? first[0];
    if (same) size.set(`${same.w}x${same.h}`);
    else [cw, ch].forEach((v, i) => (i ? h : w).set(String(v)));
  };
  const swap = () => {
    const a = w();
    w.set(h());
    h.set(a);
  };
  const save = async () => {
    if (!valid()) return;
    const [width, height] = sides();
    const f = rate();
    const w = here();
    // what the dialog says now, in this window: the focus may move to another window while the requests run
    const made = name();
    const shown = shownComposition();
    // the timeline's operations take a composition in TSX by its file
    const comp = timelineComposition();
    const bg = ground().trim();
    const duration = lengthOf(length())!;
    const lengthChanged = length().trim() !== hadLength().trim();
    try {
      if (formatDialog() === 'new') {
        await rpc('new_composition', { name: made, timeline: kind(), width, height, fps: f, duration, background: bg || CLEAR }, w);
        await w.run(loadProject);
        w.run(() => {
          openComposition(made);
          tell(tr('format.created', { name: made, size: `${width}×${height}`, fps: String(f) }));
        });
      } else {
        const had = hadGround();
        await rpc(
          'set_format',
          { composition: comp, width, height, fps: f, ...(lengthChanged ? { duration } : {}), ...(bg && bg !== had ? { background: bg } : {}) },
          w,
        );
        // saved: what shows it is read again after, and the dialog does not wait for that
        w.run(refresh).catch((e) => w.run(() => tellError(errorWords(e), e)));
        w.run(() => tell(tr('format.changed', { name: shown, size: `${width}×${height}`, fps: String(f) })));
      }
      w.run(() => formatDialog.set(null));
    } catch (e) {
      w.run(() => problem.set(errorWords(e)));
    }
  };
  const label = 'text-(length:--type-label-medium) leading-(--type-label-medium-line) font-medium text-muted-foreground';
  return (
    <Dialog
      open={!!formatDialog()}
      onOpenChange={({ open }) => !open && formatDialog.set(null)}
      accessibilityLabel={formatDialog() === 'new' ? tr('format.new') : tr('format.title')}
      style={dialogBox(DIALOG_WIDTH)}
      class="m-auto gap-(--space-5) rounded-(--radius-xl) bg-surface-container-high p-(--space-6) shadow-lg"
      backdropClass="absolute inset-0 bg-scrim/40"
      testID="format-dialog"
    >
      <Text class="text-(length:--type-title-large) leading-(--type-title-large-line) text-foreground">
        {formatDialog() === 'new' ? tr('format.new') : tr('format.title_of', { name: shownComposition() })}
      </Text>
      <Scroll class="shrink" contentClass="gap-(--space-5)" testID="format-body">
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
            <Segmented
              value={kind()}
              onChange={kind.set}
              testID="format-kind"
              items={[
                { value: 'layers', label: tr('format.layers') },
                { value: 'tracks', label: tr('format.tracks') },
              ]}
            />
          </View>
        ) : null}
        <View class="gap-(--space-3)">
          <Text class={label}>{tr('format.size')}</Text>
          <Segmented
            value={shape()}
            onChange={pickShape}
            testID="shape"
            items={SHAPES.map((s) => ({ value: s.value, label: s.ratio ?? tr('format.custom') }))}
          />
          {shape() === 'custom' ? (
            <View class="flex-row items-center gap-(--space-3)">
              <View class="flex-1">
                <TextField value={w()} onChange={w.set} label={tr('format.width_label')} placeholder={tr('format.width')} testID="format-width" />
              </View>
              <Text class="text-(length:--type-body-medium) leading-(--type-body-medium-line) text-muted-foreground">×</Text>
              <View class="flex-1">
                <TextField value={h()} onChange={h.set} label={tr('format.height_label')} placeholder={tr('format.height')} testID="format-height" />
              </View>
              <Button label={tr('format.swap')} variant="text" size="sm" onPress={swap} testID="format-swap" />
            </View>
          ) : (
            <View class="flex-row flex-wrap gap-(--space-2)">
              {SHAPES.find((s) => s.value === shape())!.sizes.map((z) => (
                <Chip
                  label={`${z.name} · ${z.w}×${z.h}`}
                  selected={size() === `${z.w}x${z.h}`}
                  onPress={() => size.set(`${z.w}x${z.h}`)}
                  testID={`size-${z.w}x${z.h}`}
                />
              ))}
            </View>
          )}
          <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground" testID="format-summary">
            {tr(sides()[1] > sides()[0] ? 'format.summary_tall' : sides()[1] < sides()[0] ? 'format.summary_wide' : 'format.summary_square', {
              size: `${sides()[0]}×${sides()[1]}`,
              ratio: ratioOf(sides()[0], sides()[1]),
            })}
          </Text>
        </View>
        <View class="gap-(--space-2)">
          <Text class={label}>{tr('format.fps')}</Text>
          <Segmented
            value={fps()}
            onChange={fps.set}
            items={[...RATE_VALUES.map((v) => ({ value: v, label: `${v} fps` })), { value: 'custom', label: tr('format.custom') }]}
          />
          {fps() === 'custom' ? (
            <View class="w-40">
              <TextField value={ownFps()} onChange={ownFps.set} label={tr('format.fps_label')} placeholder="29.97" testID="format-fps" />
            </View>
          ) : null}
          <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">{tr('format.fps_body')}</Text>
        </View>
        <View class="gap-(--space-2)">
          <Text class={`tabular-nums ${label}`}>{tr('format.duration')}</Text>
          <View class="flex-row items-center gap-(--space-2)">
            <View class="w-40">
              <TextField value={length()} onChange={length.set} label={tr('format.duration_label')} placeholder="5" testID="format-duration" />
            </View>
            <Chip
              label={tr('format.one_frame')}
              icon="image"
              selected={lengthOf(length()) === '1f'}
              onPress={() => length.set('1f')}
              testID="format-one-frame"
            />
          </View>
          <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">{tr('format.duration_body')}</Text>
        </View>
        <View class="gap-(--space-2)">
          <Text class={label}>{tr('format.background')}</Text>
          <Segmented
            value={ground() === CLEAR ? 'clear' : 'colour'}
            onChange={(v) => ground.set(v === 'clear' ? CLEAR : hadGround() !== CLEAR ? hadGround() : OLD_GROUND)}
            testID="ground"
            items={[
              { value: 'clear', label: tr('format.transparent') },
              { value: 'colour', label: tr('format.colour') },
            ]}
          />
          {ground() === CLEAR ? null : (
            <>
              <View class="flex-row flex-wrap gap-(--space-2)">
                {GROUNDS.map((g) => (
                  <Chip label={g.slice(14, -1)} selected={ground() === g} onPress={() => ground.set(g)} testID={`ground-${g.slice(14, -1)}`} />
                ))}
              </View>
              <TextField value={ground()} onChange={ground.set} label={tr('format.colour_label')} placeholder="{md.sys.color.surface}" testID="format-ground" />
            </>
          )}
          <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground" testID="format-ground-body">
            {ground() === CLEAR ? tr('format.transparent_body') : tr('format.colour_body')}
          </Text>
        </View>
        {problem() ? <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-destructive">{problem()}</Text> : null}
      </Scroll>
      <View class="flex-row justify-end gap-(--space-2)">
        <Button label={tr('common.cancel')} variant="text" onPress={() => formatDialog.set(null)} testID="format-cancel" />
        <Button label={formatDialog() === 'new' ? tr('format.create') : tr('format.save')} onPress={save} disabled={!valid()} testID="format-save" />
      </View>
      {/* the onboarding draws over the dialog while it is open */}
      <GuideLayer />
    </Dialog>
  );
}
