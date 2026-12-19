// The export dialog's 声音 (features/export.tsx): the composition's sound by itself as a sound file, written by
// `export_sound` and listed in the export queue like a video. Lossless WAV or FLAC at 16 or 24 bits, or M4A (AAC),
// MP3 or Opus at a bitrate; 48 or 44.1 kHz. The web version writes WAV, M4A and Opus at 48 kHz (web/src/sound-export.ts).
import { Text, View } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { WEB } from '../api';
import type { RpcInput } from '../../core/operation-rpc.ts';
import { LOSSLESS_SOUND, SOUND_DEFAULTS, type SoundFormat } from '../../core/sound-formats.ts';
import { scoped } from '../scope';
import { Segmented } from '../ui/tabs';

const FORMATS: SoundFormat[] = WEB ? ['wav', 'm4a', 'opus'] : ['wav', 'flac', 'm4a', 'mp3', 'opus'];
const LABEL: Record<SoundFormat, string> = { wav: 'WAV', flac: 'FLAC', m4a: 'M4A', mp3: 'MP3', opus: 'Opus' };
/** The bitrates offered for each lossy format (kbps). */
const KBPS: Partial<Record<SoundFormat, number[]>> = {
  m4a: [128, 192, 256, 320],
  mp3: [128, 192, 256, 320],
  opus: [64, 96, 128, 192],
};
type Sound = { format: SoundFormat; kbps: number; depth: 16 | 24; rate: 44_100 | 48_000 };
const START: Sound = { format: 'wav', kbps: 192, depth: SOUND_DEFAULTS.depth, rate: SOUND_DEFAULTS.rate };
export const sound = scoped<Sound>({ ...START });
export const resetSound = () => sound.set({ ...START });
const lossless = () => LOSSLESS_SOUND.includes(sound().format);
const set = (p: Partial<Sound>) => sound.update((s) => ({ ...s, ...p }));
const pickFormat = (format: SoundFormat) => set({ format, ...(KBPS[format] ? { kbps: SOUND_DEFAULTS.kbps[format as keyof typeof SOUND_DEFAULTS.kbps] } : {}) });
/** Opus is always 48 kHz, and so is the web version's mix. */
const rateFixed = () => WEB || sound().format === 'opus';

/** The file's extension: its format. */
export const soundExt = () => sound().format;
/** What export_sound takes besides the composition, its part and out. */
export const soundInput = (): Pick<RpcInput<'export_sound'>, 'format' | 'kbps' | 'depth' | 'rate'> => {
  const s = sound();
  return {
    format: s.format,
    ...(lossless() ? { depth: s.depth } : { kbps: s.kbps }),
    ...(rateFixed() ? {} : { rate: s.rate }),
  };
};
/** The file in a line: WAV · 24 位 · 48 kHz, MP3 · 192 kbps · 44.1 kHz. */
export const soundLine = () => {
  const s = sound();
  const rate = rateFixed() ? 48_000 : s.rate;
  return [LABEL[s.format], lossless() ? tr('export.sound_depth_bits', { n: s.depth }) : `${s.kbps} kbps`, `${rate / 1000} kHz`].join(' · ');
};

export function SoundOptions(props: { label: string; note: string; seconds: number }) {
  return (
    <View class="gap-(--space-5)">
      <View class="gap-(--space-2)">
        <Text class={props.label}>{tr('export.format')}</Text>
        <Segmented value={sound().format} onChange={pickFormat} items={FORMATS.map((f) => ({ value: f, label: LABEL[f] }))} testID="export-sound-format" />
        <Text class={props.note}>{tr(`export.sound_${sound().format}_note`)}</Text>
      </View>
      <If when={lossless()}>
        <View class="gap-(--space-2)">
          <Text class={props.label}>{tr('export.sound_depth')}</Text>
          <Segmented
            value={String(sound().depth)}
            onChange={(d) => set({ depth: d === '16' ? 16 : 24 })}
            items={[
              { value: '24', label: tr('export.sound_depth_bits', { n: 24 }) },
              { value: '16', label: tr('export.sound_depth_bits', { n: 16 }) },
            ]}
            testID="export-sound-depth"
          />
        </View>
      </If>
      <If when={!lossless()}>
        <View class="gap-(--space-2)">
          <Text class={props.label}>{tr('export.audio')}</Text>
          <Segmented
            value={String(sound().kbps)}
            onChange={(k) => set({ kbps: Number(k) })}
            items={(KBPS[sound().format] ?? []).map((k) => ({ value: String(k), label: `${k} kbps` }))}
            testID="export-sound-kbps"
          />
        </View>
      </If>
      <If when={!rateFixed()}>
        <View class="gap-(--space-2)">
          <Text class={props.label}>{tr('export.sound_rate')}</Text>
          <Segmented
            value={String(sound().rate)}
            onChange={(r) => set({ rate: r === '44100' ? 44_100 : 48_000 })}
            items={[
              { value: '48000', label: '48 kHz' },
              { value: '44100', label: '44.1 kHz' },
            ]}
            testID="export-sound-rate"
          />
          <Text class={props.note}>{tr('export.sound_rate_note')}</Text>
        </View>
      </If>
      <View class="gap-(--space-1) rounded-(--radius) bg-surface-container p-(--space-4)">
        <Text class="tabular-nums text-(length:--type-body-medium) leading-(--type-body-medium-line) font-medium text-foreground">
          {tr('export.sound_summary', { secs: props.seconds.toFixed(1), line: soundLine() })}
        </Text>
        <Text class={props.note}>{tr('export.sound_mix_note')}</Text>
      </View>
    </View>
  );
}
