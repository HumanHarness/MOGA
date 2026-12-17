// The Export dialog's 图片 (features/export.tsx): one frame of the composition on screen written as a picture with
// export_frame (ops/registry/export-frame.ts): the frame under the playhead or the first, PNG, JPEG or WebP, its
// background kept or left out. A one-frame composition opens the dialog here.
import { Text, View } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { exactFps, timecode } from '../../core/rate.ts';
import { scoped } from '../scope';
import { Switch } from '../ui/switch';
import { Segmented } from '../ui/tabs';

export type ImageFormat = 'png' | 'jpeg' | 'webp';
export const IMAGE_EXT: Record<ImageFormat, string> = { png: 'png', jpeg: 'jpg', webp: 'webp' };

/** Which frame: the one under the playhead, or the first. */
export const frameAt = scoped<'now' | 'first'>('now');
export const imageFormat = scoped<ImageFormat>('png');
export const clearGround = scoped(false);

export function resetFrame() {
  frameAt.set('now');
  imageFormat.set('png');
  clearGround.set(false);
}

export const pickImageFormat = (f: ImageFormat) => {
  imageFormat.set(f);
  // a JPEG has no alpha channel to keep transparency in
  if (f === 'jpeg') clearGround.set(false);
};

/** How many frames a composition of this duration has at this rate. */
export const framesOf = (d: { duration: number; fps: number }) => Math.max(1, Math.round(d.duration * exactFps(d.fps)));

/** The frame the dialog writes, at `fps`, with the playhead at `seconds`, in a composition `frames` long. */
export const frameIndex = (seconds: number, fps: number, frames: number) =>
  frameAt() === 'first' ? 0 : Math.min(frames - 1, Math.max(0, Math.round(seconds * exactFps(fps))));

export function FrameOptions(props: { label: string; note: string; frame: number; fps: number; frames: number }) {
  return (
    <>
      <View class={props.frames > 1 ? 'gap-(--space-2)' : 'hidden'}>
        <Text class={props.label}>{tr('export.frame')}</Text>
        <Segmented
          value={frameAt()}
          onChange={frameAt.set}
          testID="export-frame-at"
          items={[
            { value: 'now' as const, label: tr('export.frame_now') },
            { value: 'first' as const, label: tr('export.frame_first') },
          ]}
        />
        <Text class={`tabular-nums ${props.note}`}>{tr('export.frame_which', { n: props.frame + 1, tc: timecode(props.frame, props.fps) })}</Text>
      </View>
      <View class="gap-(--space-2)">
        <Text class={props.label}>{tr('export.format')}</Text>
        <Segmented
          value={imageFormat()}
          onChange={pickImageFormat}
          testID="export-image-format"
          items={[
            { value: 'png' as const, label: 'PNG' },
            { value: 'jpeg' as const, label: 'JPG' },
            { value: 'webp' as const, label: 'WebP' },
          ]}
        />
        <Text class={props.note}>{tr(`export.image_${imageFormat()}_note`)}</Text>
        <If when={imageFormat() !== 'jpeg'}>
          <View class="flex-row items-center gap-(--space-4)">
            <Text class="flex-1 text-(length:--type-body-medium) leading-(--type-body-medium-line) text-foreground">{tr('export.transparent')}</Text>
            <Switch checked={clearGround()} onChange={clearGround.set} label={tr('export.transparent')} testID="export-image-transparent" />
          </View>
        </If>
      </View>
    </>
  );
}
