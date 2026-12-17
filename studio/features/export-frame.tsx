// The Export dialog's 图片 (features/export.tsx): one frame of the composition written as a picture with export_frame
// (ops/registry/export-frame.ts): any frame, picked on a bar across the composition (the playhead's to start with) and
// shown as it will be written, PNG, JPEG or WebP, its background kept or left out. A one-frame composition opens the
// dialog here.
import { Image, Text, View } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { exactFps, timecode } from '../../core/rate.ts';
import { base, rpc } from '../api';
import { outPath } from '../file-url';
import { viewable } from '../in-app';
import { here, scoped } from '../scope';
import { mode } from '../store';
import { Button } from '../ui/button';
import { Slider } from '../ui/scrub';
import { Switch } from '../ui/switch';
import { Segmented } from '../ui/tabs';

export type ImageFormat = 'png' | 'jpeg' | 'webp';
export const IMAGE_EXT: Record<ImageFormat, string> = { png: 'png', jpeg: 'jpg', webp: 'webp' };

/** The frame written, counted from 0. */
export const chosenFrame = scoped(0);
export const imageFormat = scoped<ImageFormat>('png');
export const clearGround = scoped(false);

/** The dialog opens on `frame`: the playhead's in the composition on screen, else the first. */
export function resetFrame(frame = 0) {
  chosenFrame.set(frame);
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

/** The frame at `seconds` (the playhead), at `fps`, in a composition `frames` long. */
export const frameAt = (seconds: number, fps: number, frames: number) => Math.min(frames - 1, Math.max(0, Math.round(seconds * exactFps(fps))));

/** The chosen frame as a cover, once it is drawn. */
const shot = scoped<string | null>(null);
let rest: ReturnType<typeof setTimeout> | undefined;

/** Moves to `frame` of `name` and draws it once the bar has rested there a moment: a drag across asks for none of the
 * frames it passes. */
function pick(name: string, frame: number) {
  chosenFrame.set(frame);
  clearTimeout(rest);
  const w = here(),
    theme = mode(),
    project = base();
  rest = setTimeout(() => {
    // perf: at rest (the bar has stopped for 250 ms), one frame
    rpc('still', { composition: name, theme, t: [`${frame}f`], cover: true, width: 640 }, w)
      .then((r) => {
        if (r[0] && !w.closed && chosenFrame() === frame) shot.set(`${project}/${outPath(r[0].file)}`);
      })
      .catch(() => {});
  }, 250);
}

function FramePicture(props: { width: number; height: number }) {
  return (
    <View
      class="items-center justify-center self-center overflow-hidden rounded-(--radius-md) bg-surface-container-lowest"
      style={{ height: 200, aspectRatio: props.width / props.height }}
    >
      {shot() ? <Image src={viewable(shot()!)} class="h-full w-full object-contain" testID="export-frame-picture" /> : null}
    </View>
  );
}

export function FrameOptions(props: {
  label: string;
  note: string;
  name: string;
  frame: number;
  fps: number;
  frames: number;
  width: number;
  height: number;
  /** The playhead's frame, when the composition is the one on screen. */
  playhead?: number;
}) {
  shot.set(null);
  pick(props.name, props.frame);
  return (
    <>
      <View class="gap-(--space-2)">
        <FramePicture width={props.width} height={props.height} />
        <View class={props.frames > 1 ? 'gap-(--space-2)' : 'hidden'}>
          <View class="flex-row items-center gap-(--space-3)">
            <Text class={`flex-1 ${props.label}`}>{tr('export.frame')}</Text>
            <If when={props.playhead !== undefined && props.playhead !== props.frame}>
              <Button
                variant="text"
                size="sm"
                icon="crosshair"
                label={tr('export.frame_playhead')}
                onPress={() => pick(props.name, props.playhead!)}
                testID="export-frame-playhead"
              />
            </If>
          </View>
          {/* the bar grows along its row: in a column it would take the dialog's height */}
          <View class="flex-row">
            <Slider
              value={props.frame}
              min={0}
              max={props.frames - 1}
              step={1}
              px={4}
              onChange={(v) => pick(props.name, Math.round(v))}
              label={tr('export.frame')}
              text={String(props.frame + 1)}
              testID="export-frame-bar"
              handleTestID="export-frame-handle"
            />
          </View>
        </View>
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
