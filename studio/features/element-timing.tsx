// Element windows use the containing composition's clock. The stage timeline is absolute.
import { signal, Text, View } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { rpc } from '../api';
import { here } from '../scope';
import { composition, refresh, tellError, timeline } from '../store';
import { frameRate } from './frame-rate';
import { NumberField } from '../ui/scrub';
import { openGroup } from './layer-focus';
import { heldField } from './held-stage';
import { errorWords } from './error-words';

type Field = 'start' | 'end' | 'position';
type WindowProps = { element: string; start: number; end: number; sound?: boolean };

function TimeField(props: {
  field: Field;
  label: string;
  frames: number;
  fps: number;
  min: number;
  max: number;
  preview: (field: Field, frame: number) => void;
  save: (field: Field, frame: number) => Promise<void>;
}) {
  return (
    <View class="flex-row items-center gap-(--space-2)">
      <Text class="flex-1 text-(length:--type-body-small) text-muted-foreground">{props.label}</Text>
      <NumberField
        displayDecimals={3}
        value={props.frames / props.fps}
        min={props.min / props.fps}
        max={props.max / props.fps}
        step={1 / props.fps}
        onChange={(v) => props.preview(props.field, Math.max(props.min, Math.min(props.max, Math.round(v * props.fps))))}
        onEnd={(v) => void props.save(props.field, Math.round(v * props.fps))}
        label={props.label}
        testID={`timing-${props.field}`}
      />
      <Text class="text-muted-foreground">s</Text>
    </View>
  );
}

export function ElementTiming(props: WindowProps) {
  const win = here();
  const fps = () => frameRate();
  const origin = () => timeline()?.compositions?.find((g) => g.id === openGroup())?.start ?? 0;
  const frame = (t: number) => Math.round(t * fps());
  const start = () => frame(props.start) - frame(origin());
  const end = () => frame(props.end) - frame(origin());
  const draft = signal<{ start: number; end: number } | null>(null);
  const windowAt = (field: Field, n: number) => ({
    start: field === 'end' ? start() : n,
    end: field === 'position' ? n + (end() - start()) : field === 'end' ? n : end(),
  });
  const shownStart = () => draft()?.start ?? start();
  const shownEnd = () => draft()?.end ?? end();
  const write = async (field: Field, n: number) => {
    const name = composition();
    if (!name || !timeline()) return false;
    const { start: s, end: e } = windowAt(field, n);
    if (!Number.isSafeInteger(s) || !Number.isSafeInteger(e) || s < 0 || e <= s || (s === start() && e === end())) {
      return false;
    }
    const timing = { ...(field !== 'end' ? { start: s + 'f' } : {}), ...(field !== 'start' ? { end: e + 'f' } : {}) };
    try {
      await rpc('edit_elements', { composition: name, elements: [{ element: props.element, ...timing }] }, win);
      await win.run(refresh);
      return true;
    } catch (error) {
      win.run(() => tellError(errorWords(error), error));
      return false;
    }
  };
  const fieldFor = (field: Field) =>
    heldField<number>(
      'window:' + props.element + ':' + field,
      () => (field === 'end' ? end() : start()),
      (n) => draft.set(n === null ? null : windowAt(field, n)),
      (n) => ({ $timeline: { edit: 'window', element: props.element, field, ...windowAt(field, n), sound: props.sound } }),
      (n) => write(field, n),
    );
  const fields = { start: fieldFor('start'), end: fieldFor('end'), position: fieldFor('position') };
  const preview = (field: Field, n: number) => fields[field].move(n);
  const save = (field: Field, n: number) => fields[field].end(n);
  return (
    <View class="gap-(--space-1) px-(--space-2) py-(--space-1)">
      <TimeField
        field="position"
        label={tr('timeline.position')}
        frames={shownStart()}
        fps={fps()}
        min={0}
        max={Number.MAX_SAFE_INTEGER - (end() - start())}
        preview={preview}
        save={save}
      />
      <TimeField field="start" label={tr('timeline.from')} frames={shownStart()} fps={fps()} min={0} max={end() - 1} preview={preview} save={save} />
      <TimeField
        field="end"
        label={tr('timeline.end')}
        frames={shownEnd()}
        fps={fps()}
        min={start() + 1}
        max={Number.MAX_SAFE_INTEGER}
        preview={preview}
        save={save}
      />
      <View class="flex-row items-center gap-(--space-2)">
        <Text class="flex-1 tabular-nums text-(length:--type-body-small) text-muted-foreground">{tr('curve.duration')}</Text>
        <Text class="tabular-nums text-muted-foreground" testID="timing-duration">
          {+((shownEnd() - shownStart()) / fps()).toFixed(3)} s
        </Text>
      </View>
    </View>
  );
}
