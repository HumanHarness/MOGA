// The preview header's two quick choices (studio/features/preview-quality.ts): motion blur and, where the preview
// bakes (not the web version, which has no encoder), resolution. They sit by the preview, not in Settings, so a
// heavy shot can be switched and watched again in one move.
import { WEB } from '../api';
import { Picker } from '../ui/select';
import { t as tr } from 'nsh/i18n';
import {
  MOTION_LEVELS,
  previewMotion,
  previewResolution,
  RESOLUTIONS,
  setPreviewMotion,
  setPreviewResolution,
  type MotionLevel,
  type Resolution,
} from './preview-quality';

export function PreviewQuality() {
  return (
    <>
      <Picker
        items={MOTION_LEVELS.map((value) => ({ value, title: tr(`preview.motion_item.${value}`), short: tr(`preview.motion_short.${value}`) }))}
        value={previewMotion()}
        onChange={(v) => setPreviewMotion(v as MotionLevel)}
        label={tr('settings.motion')}
        align="end"
        wide
        testID="preview-motion"
      />
      {WEB ? null : (
        <Picker
          items={RESOLUTIONS.map((value) => ({ value, title: tr(`preview.resolution_item.${value}`), short: tr(`preview.resolution_short.${value}`) }))}
          value={previewResolution()}
          onChange={(v) => setPreviewResolution(v as Resolution)}
          label={tr('settings.resolution')}
          align="end"
          wide
          testID="preview-resolution"
        />
      )}
    </>
  );
}
