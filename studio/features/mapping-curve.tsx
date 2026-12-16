import { Canvas, View, token, type GestureResponderEvent } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { Picker } from '../ui/select';
import type { MappingCurve, Mapping } from '../../core/mapping-input.ts';
import { mappedValue } from '../../core/tsx-mapping.ts';

const items = () => [
  { value: 'linear', title: tr('graph.linear') },
  { value: 'quad', title: tr('graph.quad') },
  { value: 'smooth', title: tr('graph.smooth') },
  { value: 'step', title: tr('graph.threshold') },
  { value: 'bezier', title: tr('graph.bezier') },
];
export function curveTitle(curve?: MappingCurve) {
  return items().find((item) => item.value === (Array.isArray(curve) ? 'bezier' : curve))?.title ?? tr('graph.linear');
}
export function CurveChoice(props: { curve?: MappingCurve; onChange: (value: MappingCurve) => void; id: string }) {
  return (
    <Picker
      label={tr('graph.mapping')}
      size="sm"
      value={Array.isArray(props.curve) ? 'bezier' : (props.curve ?? 'linear')}
      items={items()}
      testID={props.id}
      onChange={(v) => props.onChange(v === 'bezier' ? [0.25, 0.1, 0.75, 0.9] : (v as MappingCurve))}
    />
  );
}

const pad = 9;
const unit = (v: number) => Math.min(1, Math.max(0, v));
export function MappingPlot(props: { map: Mapping; input: number; change: (m: Mapping) => void }) {
  let w = 1,
    h = 1,
    handle = 0;
  let original: Mapping | undefined;
  const xy = (e: GestureResponderEvent) => ({ x: unit((e.locationX - pad) / w), y: unit(1 - (e.locationY - pad) / h) });
  const move = (e: GestureResponderEvent) => {
    if (!original || !Array.isArray(original.curve)) return;
    const { x, y } = xy(e);
    const curve: [number, number, number, number] = [...original.curve];
    curve[handle] = +x.toFixed(3);
    curve[handle + 1] = +y.toFixed(3);
    props.change({ ...original, curve });
  };
  return (
    <View
      testID="mapping-plot"
      class="h-14 self-stretch"
      onStartShouldSetResponder={() => Array.isArray(props.map.curve)}
      onResponderGrant={(e: GestureResponderEvent) => {
        const c = props.map.curve;
        if (!Array.isArray(c)) return;
        original = props.map;
        const { x, y } = xy(e);
        handle = Math.hypot((x - c[0]) * w, (y - c[1]) * h) <= Math.hypot((x - c[2]) * w, (y - c[3]) * h) ? 0 : 2;
      }}
      onResponderMove={move}
      onResponderRelease={() => {
        original = undefined;
      }}
      onResponderTerminate={() => {
        if (original) props.change(original);
        original = undefined;
      }}
    >
      <Canvas
        class="flex-1"
        draw={(ctx, size) => {
          w = Math.max(1, size.width - pad * 2);
          h = Math.max(1, size.height - pad * 2);
          ctx.clearRect(0, 0, size.width, size.height);
          const m = props.map;
          const x = (u: number) => pad + u * w;
          const y = (v: number) => pad + (1 - v) * h;
          const normalized = { ...m, min: 0, max: 1, low: 0, high: 1 };
          const progress = (u: number) => mappedValue(normalized, u);
          const point = (a: number, b: number, r: number) => {
            ctx.beginPath();
            ctx.arc(x(a), y(b), r, 0, Math.PI * 2);
            ctx.fill();
          };
          const line = (a: number, b: number, c: number, d: number) => {
            ctx.beginPath();
            ctx.moveTo(x(a), y(b));
            ctx.lineTo(x(c), y(d));
            ctx.stroke();
          };
          ctx.strokeStyle = token('muted-foreground') as string;
          ctx.lineWidth = 1;
          ctx.globalAlpha = 0.35;
          ctx.setLineDash([3, 3]);
          line(0, 0, 1, 0);
          line(0, 1, 1, 1);
          line(0.5, 0, 0.5, 1);
          ctx.setLineDash([]);
          ctx.globalAlpha = 1;
          const c = m.curve;
          if (Array.isArray(c)) {
            line(0, 0, c[0], c[1]);
            line(1, 1, c[2], c[3]);
            ctx.fillStyle = token('primary') as string;
            point(c[0], c[1], 6);
            point(c[2], c[3], 6);
            ctx.fillStyle = token('secondary-container') as string;
            point(c[0], c[1], 3);
            point(c[2], c[3], 3);
          }
          ctx.strokeStyle = token('tertiary') as string;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(x(0), y(0));
          if (c === 'step') {
            ctx.lineTo(x(0.5), y(0));
            ctx.lineTo(x(0.5), y(1));
            ctx.lineTo(x(1), y(1));
          } else for (let i = 1; i <= 60; i++) ctx.lineTo(x(i / 60), y(progress(i / 60)));
          ctx.stroke();
          if (Number.isFinite(props.input)) {
            const u = unit((props.input - m.min) / (m.max - m.min));
            ctx.fillStyle = token('primary') as string;
            point(u, progress(u), 4);
          }
        }}
      />
    </View>
  );
}
