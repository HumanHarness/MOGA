// The export dialog's loudness (features/export.tsx, docs/decisions/media.md#loudness): a target picked from the
// presets (ops/encode.ts LOUDNESS_PRESETS) and brought about with one press (normalize_loudness), which measures each
// composition exported once and writes the gain on it, so the preview plays it at once and the export writes it.
// Opened again after the sound changed, it says which compositions have moved more than 1 LU from what they were
// brought to (measure_loudness's drift), the cue to press again.
import { Text, View } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { rpc } from '../api';
import { scoped } from '../scope';
import { tellError } from '../store';
import { errorWords } from './error-words';
import { Button } from '../ui/button';
import { Picker } from '../ui/select';

type Preset = 'streaming' | 'apple' | 'podcast' | 'broadcast' | 'atsc';
const PRESETS: Preset[] = ['streaming', 'apple', 'podcast', 'broadcast', 'atsc'];
/** The target picked. */
export const loudnessPreset = scoped<Preset>('streaming');
/** What the last press did, a line per composition; null before. */
const said = scoped<string[] | null>(null);
const busy = scoped(false);
/** The compositions whose mix has moved from the loudness written on them, a line each; empty when none has. */
const drifted = scoped<string[]>([]);

const fixed = (v: number | null | undefined) => (v === null || v === undefined ? '–' : v.toFixed(1));

/** Brings each of `names` to the target picked. */
async function normalize(names: string[]) {
  busy.set(true);
  said.set(null);
  try {
    const lines: string[] = [];
    for (const composition of names) {
      const r = await rpc('normalize_loudness', { composition, preset: loudnessPreset() });
      if (!('gain' in r)) continue;
      const line = tr('export.loudness_done', {
        lufs: fixed(r.after.integrated),
        tp: fixed(r.after.truePeak),
        gain: `${r.gain >= 0 ? '+' : ''}${r.gain.toFixed(1)}`,
      });
      lines.push(names.length > 1 ? `${composition} · ${line}` : line);
    }
    said.set(lines);
    drifted.set([]);
  } catch (e) {
    tellError(errorWords(e), e);
  } finally {
    busy.set(false);
  }
}

/** The row as the dialog opens on `names`: nothing said yet, and each normalized one measured for drift. */
export function resetLoudness(names: string[]) {
  said.set(null);
  drifted.set([]);
  if (names.length) void checkDrift(names);
}

/** Measures each of `names` that was normalized, and says which have drifted since. */
async function checkDrift(names: string[]) {
  const lines: string[] = [];
  for (const composition of names) {
    try {
      const r = await rpc('measure_loudness', { composition });
      if (!('drift' in r) || !r.note || r.integrated === null || r.master?.loudness === undefined) continue;
      const line = tr('export.loudness_drift', { was: fixed(r.master.loudness), now: fixed(r.integrated) });
      lines.push(names.length > 1 ? `${composition} · ${line}` : line);
    } catch {
      // a composition that cannot be measured here (no engine, no sound) has nothing to say about drift
    }
  }
  drifted.set(lines);
}

/** The loudness row: a target and the press that brings the compositions to it. */
export function Loudness(props: { label: string; note: string; names: string[] }) {
  const line = () => said()?.join('\n') ?? (drifted().length ? drifted().join('\n') : tr('export.loudness_note'));
  // only a TSX composition carries a master
  return (
    <If when={props.names.length}>
      <View class="gap-(--space-2)" testID="export-loudness">
        <Text class={props.label}>{tr('export.loudness')}</Text>
        <View class="flex-row items-center gap-(--space-2)">
          <View class="flex-1">
            <Picker
              label={tr('export.loudness')}
              value={loudnessPreset()}
              items={PRESETS.map((p) => ({ value: p, title: tr(`export.loudness_${p}`) }))}
              onChange={(p) => loudnessPreset.set(PRESETS.find((x) => x === p) ?? 'streaming')}
              outlined
              testID="export-loudness-preset"
            />
          </View>
          <Button
            label={busy() ? tr('export.loudness_applying') : tr('export.loudness_apply')}
            variant="tonal"
            size="sm"
            disabled={busy() || !props.names.length}
            onPress={() => void normalize(props.names)}
            testID="export-loudness-apply"
          />
        </View>
        <Text class={`tabular-nums ${props.note}`} testID="export-loudness-said">
          {line()}
        </Text>
      </View>
    </If>
  );
}
