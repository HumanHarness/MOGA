// The export dialog's encoding (features/export.tsx): the file it writes (MP4, WebM or ProRes .mov), whether it keeps
// transparency, final or draft, and the advanced settings that start from them (what render's `encode` takes; final
// and draft are ops/encode.ts ENCODE_DEFAULTS).
import { Text, View } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { WEB } from '../api';
import type { RpcInput } from '../../core/operation-rpc.ts';
import { scoped } from '../scope';
import { TextField } from '../ui/field';
import { Picker } from '../ui/select';
import { Switch } from '../ui/switch';
import { Segmented } from '../ui/tabs';
import { AUDIO_CODECS_OF, type AudioCodec } from '../../core/sound-formats.ts';

export const quality = scoped<'final' | 'draft'>('final');

type Codec = 'h264' | 'h265' | 'vp9' | 'prores';
type Preset = NonNullable<NonNullable<RpcInput<'render'>['encode']>['preset']>;
const PRESETS: Preset[] = ['ultrafast', 'superfast', 'veryfast', 'faster', 'fast', 'medium', 'slow', 'slower', 'veryslow'];
/** The file a video is written as: MP4 (H.264 or H.265), WebM (VP9) or ProRes .mov; the last two keep transparency. */
export type Format = 'mp4' | 'webm' | 'mov';
export const format = scoped<Format>('mp4');
export const transparent = scoped(false);
const FORMAT_CODEC: Record<Format, Codec> = { mp4: 'h264', webm: 'vp9', mov: 'prores' };
export const pickFormat = (f: Format) => {
  format.set(f);
  // MP4 has no alpha channel to keep transparency in
  if (f === 'mp4') transparent.set(false);
  const codec = f === 'mp4' && enc().codec === 'h265' ? 'h265' : FORMAT_CODEC[f];
  // each file carries its own sound: a WebM's is Opus, an MP4's AAC
  const sound = AUDIO_CODECS_OF[codec].includes(enc().sound) ? enc().sound : AUDIO_CODECS_OF[codec][0]!;
  setEnc({ codec, sound, audio: nearest(KBPS[sound] ?? [], enc().audio) });
};
export const pickTransparent = (on: boolean) => {
  transparent.set(on);
  if (on && format() === 'mp4') pickFormat('webm');
};
type Enc = { codec: Codec; rate: 'crf' | 'bitrate'; crf: number; mbps: number; preset: Preset; keyframe: number; sound: AudioCodec; audio: number };
const DEFAULTS: Record<'final' | 'draft', Enc> = {
  final: { codec: 'h264', rate: 'crf', crf: 18, mbps: 8, preset: 'veryfast', keyframe: 2, sound: 'aac', audio: 192 },
  draft: { codec: 'h264', rate: 'crf', crf: 26, mbps: 3, preset: 'ultrafast', keyframe: 2, sound: 'aac', audio: 128 },
};
/** The bitrates offered for each lossy sound codec (kbps): AAC's usual steps, and Opus's, which sounds as good lower. */
const KBPS: Partial<Record<AudioCodec, number[]>> = { aac: [96, 128, 160, 192, 256, 320], opus: [64, 96, 128, 160, 192, 256] };
/** The step in `steps` nearest `kbps`. */
const nearest = (steps: number[], kbps: number) => steps.reduce((a, b) => (Math.abs(b - kbps) < Math.abs(a - kbps) ? b : a), steps[0] ?? kbps);
const SOUND_NAME: Record<AudioCodec, string> = { aac: 'AAC', opus: 'Opus', pcm: 'PCM', none: '' };
export const enc = scoped<Enc>({ ...DEFAULTS.final });
export const advanced = scoped(false);
/** Text fields of the advanced settings, as typed (a number is read from them when it is one). */
const typed = scoped({ crf: '18', mbps: '8', keyframe: '2' });
const setEnc = (p: Partial<Enc>) => enc.update((e) => ({ ...e, ...p }));
export const pickQuality = (q: 'final' | 'draft') => {
  quality.set(q);
  const codec = format() === 'mp4' ? DEFAULTS[q].codec : FORMAT_CODEC[format()];
  const sound = AUDIO_CODECS_OF[codec][0]!;
  enc.set({ ...DEFAULTS[q], codec, sound, audio: nearest(KBPS[sound] ?? [], DEFAULTS[q].audio) });
  typed.set({ crf: String(DEFAULTS[q].crf), mbps: String(DEFAULTS[q].mbps), keyframe: String(DEFAULTS[q].keyframe) });
};
const numberIn = (t: string, lo: number, hi: number) => {
  const n = Number(t.trim());
  return t.trim() && Number.isFinite(n) && n >= lo && n <= hi ? n : null;
};
export const typedOk = () =>
  (enc().rate === 'crf' ? numberIn(typed().crf, 0, 51) !== null : numberIn(typed().mbps, 0.1, 200) !== null) && numberIn(typed().keyframe, 0.1, 60) !== null;
/** The encoding as render's `encode` takes it. */
export const encodeInput = () => {
  const e = enc();
  return {
    codec: e.codec,
    // ProRes has no CRF or bitrate: its profile is its quality
    ...(e.codec === 'prores' ? {} : e.rate === 'crf' ? { crf: e.crf } : { bitrate: Math.round(e.mbps * 1000) }),
    preset: e.preset,
    keyframe: e.keyframe,
    audioCodec: e.sound,
    // PCM has no bitrate, and no sound none
    ...(KBPS[e.sound] ? { audio: e.audio } : {}),
  };
};
/** The sound in a few words: 音频 AAC 192 kbps, PCM 24 位, 无声音. */
const soundWords = (e: Enc) =>
  e.sound === 'none'
    ? tr('export.audio_none')
    : e.sound === 'pcm'
      ? tr('export.audio_pcm')
      : tr('export.audio_codec_kbps', { codec: SOUND_NAME[e.sound], kbps: e.audio });
const codecName = (c: Codec) =>
  c === 'h265' ? 'H.265' : c === 'vp9' ? 'WebM · VP9' : c === 'prores' ? (transparent() ? 'ProRes 4444' : 'ProRes 422 HQ') : 'H.264';
/** The encoding in a line: H.264 · CRF 18 · veryfast · 关键帧 2 秒 · 声音 192 kbps. */
export const encLine = (e: Enc) =>
  [
    codecName(e.codec),
    ...(transparent() ? [tr('export.transparent')] : []),
    ...(e.codec === 'prores' ? [] : [e.rate === 'crf' ? `CRF ${e.crf}` : `${e.mbps} Mbps`]),
    ...(WEB || e.codec === 'prores' ? [] : [e.preset]),
    ...(e.codec === 'prores' ? [] : [tr('export.keyframe_every', { secs: e.keyframe })]),
    soundWords(e),
  ].join(' · ');

/** The file a video is written as, and whether it keeps transparency (which MP4 cannot). */
/** `opaque`: what is exported has no clear ground to keep (a TSX composition renders opaque). */
export function FormatPicker(props: { label: string; note: string; opaque?: boolean }) {
  return (
    <View class="gap-(--space-2)">
      <Text class={props.label}>{tr('export.format')}</Text>
      <Segmented
        value={format()}
        onChange={pickFormat}
        testID="export-format"
        items={[
          { value: 'mp4' as const, label: 'MP4' },
          { value: 'webm' as const, label: 'WebM' },
          // the browser has no ProRes encoder
          ...(WEB ? [] : [{ value: 'mov' as const, label: 'ProRes' }]),
        ]}
      />
      <Text class={props.note}>{tr(`export.format_${format()}_note`)}</Text>
      <If when={!props.opaque}>
        <View class="flex-row items-center gap-(--space-4)">
          <Text class="flex-1 text-(length:--type-body-medium) leading-(--type-body-medium-line) text-foreground">{tr('export.transparent')}</Text>
          <Switch checked={transparent()} onChange={pickTransparent} label={tr('export.transparent')} testID="export-transparent" />
        </View>
      </If>
      <If when={transparent()}>
        <Text class={props.note}>{tr('export.transparent_note')}</Text>
      </If>
    </View>
  );
}

/** The advanced encoding settings, under the quality row: each starts from final's or draft's value. */
export function Advanced(props: { label: string; note: string }) {
  const field = (k: 'crf' | 'mbps' | 'keyframe', lo: number, hi: number, key: 'crf' | 'mbps' | 'keyframe') => (t: string) => {
    typed.update((x) => ({ ...x, [k]: t }));
    const n = numberIn(t, lo, hi);
    if (n !== null) setEnc({ [key]: n });
  };
  return (
    <View class="gap-(--space-4) rounded-(--radius) bg-surface-container p-(--space-4)" testID="export-advanced-body">
      <View class={enc().codec === 'prores' ? 'hidden' : 'flex-row flex-wrap gap-(--space-6)'}>
        <View class={format() === 'mp4' ? 'gap-(--space-2)' : 'hidden'}>
          <Text class={props.label}>{tr('export.codec')}</Text>
          <Segmented
            value={enc().codec}
            onChange={(c) => setEnc({ codec: c })}
            items={[
              { value: 'h264' as const, label: 'H.264' },
              { value: 'h265' as const, label: 'H.265' },
            ]}
            testID="export-codec"
          />
        </View>
        <View class="gap-(--space-2)">
          <Text class={props.label}>{tr('export.rate')}</Text>
          <Segmented
            value={enc().rate}
            onChange={(r) => setEnc({ rate: r })}
            items={[
              { value: 'crf' as const, label: tr('export.rate_crf') },
              { value: 'bitrate' as const, label: tr('export.rate_bitrate') },
            ]}
            testID="export-rate"
          />
        </View>
      </View>
      <If when={format() === 'mp4'}>
        <Text class={props.note}>{enc().codec === 'h265' ? tr('export.codec_h265_note') : tr('export.codec_h264_note')}</Text>
      </If>
      <View class={enc().codec === 'prores' ? 'hidden' : 'flex-row gap-(--space-4)'}>
        <View class="flex-1 gap-(--space-2)">
          <Text class={props.label}>{enc().rate === 'crf' ? tr('export.crf') : tr('export.mbps')}</Text>
          {enc().rate === 'crf' ? (
            <TextField value={typed().crf} onChange={field('crf', 0, 51, 'crf')} label={tr('export.crf')} placeholder="18" testID="export-crf" />
          ) : (
            <TextField value={typed().mbps} onChange={field('mbps', 0.1, 200, 'mbps')} label={tr('export.mbps')} placeholder="8" testID="export-mbps" />
          )}
        </View>
        <View class="flex-1 gap-(--space-2)">
          <Text class={props.label}>{tr('export.keyframe')}</Text>
          <TextField
            value={typed().keyframe}
            onChange={field('keyframe', 0.1, 60, 'keyframe')}
            label={tr('export.keyframe')}
            placeholder="2"
            testID="export-keyframe"
          />
        </View>
      </View>
      <If when={enc().codec !== 'prores'}>
        <Text class={props.note}>{enc().rate === 'crf' ? tr('export.crf_note') : tr('export.mbps_note')}</Text>
      </If>
      <If when={!WEB && enc().codec !== 'prores'}>
        <View class="gap-(--space-2)">
          <Text class={props.label}>{tr('export.preset')}</Text>
          <Picker
            label={tr('export.preset')}
            value={enc().preset}
            items={PRESETS.map((p) => ({ value: p, title: p === DEFAULTS.final.preset ? `${p} · ${tr('export.preset_default')}` : p }))}
            onChange={(p) => setEnc({ preset: PRESETS.find((x) => x === p) ?? DEFAULTS.final.preset })}
            outlined
            testID="export-preset"
          />
          <Text class={props.note}>{tr('export.preset_note')}</Text>
        </View>
      </If>
      <View class="gap-(--space-2)">
        <Text class={props.label}>{tr('export.audio_codec')}</Text>
        <Segmented
          value={enc().sound}
          onChange={(a) => setEnc({ sound: a, audio: nearest(KBPS[a] ?? [], enc().audio) })}
          items={AUDIO_CODECS_OF[enc().codec].map((a) => ({
            value: a,
            label: a === 'none' ? tr('export.audio_off') : a === 'pcm' ? 'PCM 24-bit' : SOUND_NAME[a],
          }))}
          testID="export-audio-codec"
        />
        <Text class={props.note}>{tr(`export.audio_${enc().sound}_note`)}</Text>
      </View>
      <If when={KBPS[enc().sound]}>
        <View class="gap-(--space-2)">
          <Text class={props.label}>{tr('export.audio')}</Text>
          <Segmented
            value={String(enc().audio)}
            onChange={(a) => setEnc({ audio: Number(a) })}
            items={(KBPS[enc().sound] ?? []).map((a) => ({ value: String(a), label: String(a) }))}
            testID="export-audio"
          />
        </View>
      </If>
      <If when={WEB}>
        <Text class={props.note}>{tr('export.web_rate_note')}</Text>
      </If>
    </View>
  );
}
