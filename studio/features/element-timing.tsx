// Element windows use the containing composition's clock. The stage timeline is absolute.
import { signal, Text, View } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { op } from '../api';
import { here } from '../scope';
import { composition, refresh, tellError, timeline } from '../store';
import { NumberField } from '../ui/scrub';
import { openGroup } from './layer-focus';

type Field = 'start' | 'end';
type WindowProps = { element: string; start: number; end: number; sound?: boolean };

function TimeField(props: {
  field: Field;
  label: string;
  frames: number;
  fps: number;
  min: number;
  max: number;
  locked: boolean;
  save: (field: Field, frame: number) => Promise<void>;
}) {
  const draft = signal<number | null>(null);
  const commit = async (seconds: number) => {
    const frame = Math.round(seconds * props.fps);
    try {
      if (frame !== props.frames) await props.save(props.field, frame);
    } finally {
      draft.set(null);
    }
  };
  return (
    <View class="flex-row items-center gap-(--space-2)">
      <Text class="flex-1 text-(length:--type-body-small) text-muted-foreground">{props.label}</Text>
      <If when={!props.locked} else={<Text class="tabular-nums">{+(props.frames / props.fps).toFixed(3)}</Text>}>
        <NumberField
          displayDecimals={3}
          value={draft() ?? props.frames / props.fps}
          min={props.min / props.fps}
          max={props.max / props.fps}
          step={1 / props.fps}
          onChange={(v) => draft.set(v === props.frames / props.fps ? null : v)}
          onEnd={(v) => void commit(v)}
          label={props.label}
          testID={`timing-${props.field}`}
        />
      </If>
      <Text class="text-muted-foreground">s</Text>
    </View>
  );
}

export function ElementTiming(props: WindowProps) {
  const win = here();
  const fps = () => timeline()?.fps ?? 30;
  const origin = () => timeline()?.compositions?.find((g) => g.id === openGroup())?.start ?? 0;
  const frame = (t: number) => Math.round(t * fps());
  const start = () => frame(props.start) - frame(origin());
  const end = () => frame(props.end) - frame(origin());
  const bindings = () => timeline()?.sequenceTiming;
  const binding = () => {
    const b = bindings();
    return b && Object.hasOwn(b, props.element) ? b[props.element] : undefined;
  };
  const save = async (field: Field, n: number) => {
    const name = composition(),
      tl = timeline();
    if (!name || !tl) return;
    const s = field === 'start' ? n : start(),
      e = field === 'end' ? n : end();
    if (s < 0 || e <= s || !Number.isSafeInteger(n)) return;
    const ticks = (v: number) => v + 'f';
    const anchor = binding();
    try {
      if (props.sound || (typeof anchor === 'string' && field === 'start')) {
        const id = props.element.replace(/~/g, '~0').replace(/\//g, '~1');
        const patch: { op: 'add'; path: string; value: number | string }[] = [];
        if (props.sound) {
          if (field === 'start') patch.push({ op: 'add', path: `/meta/sounds/${id}/at`, value: s / fps() });
          patch.push({ op: 'add', path: `/meta/sounds/${id}/dur`, value: (e - s) / fps() });
        } else {
          const part = tl.compositions?.find((g) => g.id === anchor) ?? tl.tracks.flatMap((t) => t.parts).find((p) => p.layer === anchor);
          if (!part) throw new Error('Missing sequence part: ' + anchor);
          patch.push(
            { op: 'add', path: `/elements/${id}/attach/at`, value: ticks(s + frame(origin()) - frame(part.start)) },
            { op: 'add', path: `/elements/${id}/dur`, value: ticks(e - s) },
          );
        }
        await op('patch_composition', { name, patch }, win);
      } else {
        const timing = anchor !== undefined ? { dur: ticks(e - s) } : field === 'start' ? { start: ticks(s) } : { end: ticks(e) };
        await op('edit_elements', { composition: name, elements: [{ element: props.element, ...timing }] }, win);
      }
      await win.run(refresh);
    } catch (error) {
      win.run(() => tellError((error as Error).message, error));
    }
  };
  return (
    <View class="gap-(--space-1) px-(--space-2) py-(--space-1)">
      <TimeField field="start" label={tr('timeline.from')} frames={start()} fps={fps()} min={0} max={end() - 1} locked={binding() === null} save={save} />
      <TimeField field="end" label={tr('timeline.end')} frames={end()} fps={fps()} min={start() + 1} max={Number.MAX_SAFE_INTEGER} locked={false} save={save} />
      <View class="flex-row items-center gap-(--space-2)">
        <Text class="flex-1 text-(length:--type-body-small) text-muted-foreground">{tr('curve.duration')}</Text>
        <Text class="tabular-nums text-muted-foreground" testID="timing-duration">
          {+((end() - start()) / fps()).toFixed(3)} s
        </Text>
      </View>
    </View>
  );
}
