// 平滑, beside 曲线预设 in the curve area's header: a run of a number's keyframes (from the first picked to the last,
// three or more; with none picked, all of them) smoothed into fewer. Its popover asks how many stay (their first and
// last included); the fit (core/fit-keys.ts, the same as set_param fit writes) is worked out here when it opens and as
// the count changes, drawn over the plot as a dashed curve with a ring on each keyframe kept (drawGhost), with how far
// it strays from the motion now, and 应用 writes it as one change (undo takes it back).
import { signal, Text, token, View, type CanvasRenderingContext2D } from 'nsh';
import { Popover } from 'nsh/base';
import { t as tr } from 'nsh/i18n';
import { Button } from '../ui/button';
import { Slider } from '../ui/scrub';
import { canFitProp } from '../../core/params.ts';
import { fitStops, type FitResult } from '../../core/fit-keys.ts';
import { sampler, type Sampler } from '../../core/sampler.ts';
import { fitKeys, type Target } from './params';
import type { CurveStop, Plot } from './curve-maths';

/** The popup's width (points), and the most keyframes a run may keep. */
const POP_W = 300;
const MOST = 24;

/** A fit shown over the plot while the popover is open: the run's stretch (seconds from the element's start), the
 * keyframes kept, and the value they draw at any moment of it. */
export type FitGhost = { from: number; to: number; stops: CurveStop[]; at: (t: number) => number };

/** The run 平滑 acts on: from the first picked keyframe to the last when that spans three or more, else (with fewer
 * picked) every keyframe of the value; null when that is under three or any of them is not a number. */
export function runOf(stops: readonly CurveStop[], picked: readonly number[]): [number, number] | null {
  const i0 = picked.length > 1 ? Math.min(...picked) : 0,
    i1 = picked.length > 1 ? Math.max(...picked) : stops.length - 1;
  if (i1 - i0 < 2) return null;
  for (let i = i0; i <= i1; i++) if (typeof stops[i]?.v !== 'number') return null;
  return [i0, i1];
}

/** Draws a fit over the plot's value curve: dashed in the foreground colour, a ring on each keyframe it keeps. */
export function drawGhost(cx: CanvasRenderingContext2D, g: FitGhost | null, pl: Plot, xa: number, xb: number, ink: string) {
  if (!g) return;
  cx.strokeStyle = token('foreground') as string;
  cx.lineWidth = 2.4;
  cx.setLineDash([6, 4]);
  cx.beginPath();
  const x0 = Math.max(xa, pl.x(g.from)),
    x1 = Math.min(xb, pl.x(g.to));
  for (let x = x0; x <= x1 + 0.01; x += 1.5) {
    const at = Math.min(x, x1);
    const y = pl.y(g.at(pl.t(at)));
    if (x === x0) cx.moveTo(at, y);
    else cx.lineTo(at, y);
  }
  cx.stroke();
  cx.setLineDash([]);
  cx.lineWidth = 2;
  for (const k of g.stops) {
    const x = pl.x(k.t);
    if (x < xa - 6 || x > xb + 6) continue;
    cx.beginPath();
    cx.arc(x, pl.y(Number(k.v)), 6, 0, Math.PI * 2);
    cx.stroke();
  }
  cx.strokeStyle = ink;
}

/** `cur` the value picked (its name and unit) and its element's frame rate, `stops` its keyframes, `picked` the ones picked on the plot,
 * `sampler` them compiled; `ghost` takes the fit shown over the plot (null when none). */
export function KeySmooth(props: {
  cur: () => { x: { name: string; prop: string; unit?: string }; p: { fps: number } } | null;
  target: () => Target | null;
  stops: () => CurveStop[];
  picked: () => number[];
  sampler: () => Sampler;
  ghost: (g: FitGhost | null) => void;
  onApplied: () => void;
}) {
  const open = signal(false);
  const count = signal(3);
  const fit = signal<{ r: [number, number]; res: FitResult } | null>(null);
  const run = () => {
    const prop = props.cur()?.x.prop;
    return prop && canFitProp(prop) ? runOf(props.stops(), props.picked()) : null;
  };
  const size = () => {
    const r = run();
    return r ? r[1] - r[0] + 1 : 0;
  };
  /** The most keyframes it may keep: one fewer than the run has, and no more than MOST for a long one. */
  const most = () => Math.max(2, Math.min(size() - 1, MOST));
  const n = () => Math.min(count(), most());
  const close = () => {
    open.set(false);
    fit.set(null);
    props.ghost(null);
  };
  /** Works the fit out again (as the popover opens or the count changes) and shows it over the plot. */
  const refit = () => {
    const r = run();
    if (!r) return close();
    const sm = props.sampler();
    const res = fitStops(props.stops(), r[0], r[1], (t) => sm.numberAt(t), props.cur()?.p.fps ?? 30, { count: n() });
    fit.set({ r, res });
    const kept = res.stops.slice(r[0], r[0] + res.kept.length);
    const drawn = sampler(kept, {});
    props.ghost({ from: kept[0]!.t, to: kept.at(-1)!.t, stops: kept, at: (t) => drawn.numberAt(t) });
  };
  const apply = () => {
    const f = fit();
    const name = props.cur()?.x.name;
    if (!f || !name) return;
    const s = props.stops();
    void fitKeys(name, s[f.r[0]]!.t, s[f.r[1]]!.t, n(), props.target()).then(() => props.onApplied());
    close();
  };
  const strays = () => {
    const f = fit();
    if (!f) return '';
    const e = f.res.error;
    const by = `${e.toFixed(e >= 10 ? 0 : e >= 1 ? 1 : 2)}${props.cur()?.x.unit ?? ''}`;
    return tr('curve.smooth_strays', { by, share: `${(f.res.relative * 100).toFixed(1)}%` });
  };
  return (
    <Popover
      open={open()}
      onOpenChange={({ open: o }) => {
        if (!o) return close();
        open.set(true);
        refit();
      }}
      placement="top"
      align="end"
      offset={6}
      margin={8}
      popupClass="rounded-(--radius-lg) bg-surface-container-high shadow-lg"
      trigger={<Button label={tr('curve.smooth')} icon="wand-sparkles" variant="tonal" size="sm" disabled={!run()} testID="curve-smooth" />}
    >
      <View class="gap-(--space-3) p-(--space-4)" style={{ width: POP_W }} testID="curve-smooth-popup">
        <View class="gap-(--space-1)">
          <Text class="text-(length:--type-title-small) leading-(--type-title-small-line) font-medium text-foreground">{tr('curve.smooth_title')}</Text>
          <Text class="tabular-nums text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">
            {tr(props.picked().length > 1 ? 'curve.smooth_hint' : 'curve.smooth_hint_all', { n: String(size()) })}
          </Text>
        </View>
        <View class="flex-row items-center justify-between">
          <Text class="text-(length:--type-label-medium) leading-(--type-label-medium-line) text-foreground">{tr('curve.smooth_keep')}</Text>
          <Text class="tabular-nums text-(length:--type-label-medium) leading-(--type-label-medium-line) font-medium text-foreground" testID="curve-smooth-n">
            {`${n()} / ${size()}`}
          </Text>
        </View>
        <Slider
          value={n()}
          min={2}
          max={most()}
          step={1}
          onChange={(v) => {
            count.set(Math.round(v));
            refit();
          }}
          label={tr('curve.smooth_keep')}
          testID="curve-smooth-count"
        />
        <Text class="tabular-nums text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground" testID="curve-smooth-strays">
          {strays()}
        </Text>
        <View class="flex-row justify-end gap-(--space-2)">
          <Button label={tr('curve.smooth_cancel')} variant="text" size="sm" onPress={close} testID="curve-smooth-cancel" />
          <Button label={tr('curve.smooth_apply')} size="sm" onPress={apply} disabled={!fit()} testID="curve-smooth-apply" />
        </View>
      </View>
    </Popover>
  );
}
