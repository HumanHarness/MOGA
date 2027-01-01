// What the preview over the whole screen (full-screen.ts) draws of its own: its button in the preview's header, the
// picture as one button that plays and pauses, and the strip at its foot, which goes while the film plays and the
// pointer rests.
import { signal, View } from 'nsh';
import { Button as Press } from 'nsh/base';
import { t as tr } from 'nsh/i18n';
import { playing } from '../store';
import { IconButton } from '../ui/button';
import { withKeys } from '../key-store';
import { setFullPreview } from './full-screen';
import { Clock } from './preview-clock';
import { PlayBar } from './preview-time';
import { stirred } from './preview-zoom';
import { VolumeControl } from './volume';

/** The preview header's button. */
export function FullPreviewButton() {
  return (
    <IconButton
      size="sm"
      icon="maximize-2"
      label={tr('preview.full_screen')}
      hint={withKeys(tr('preview.full_screen'), 'full-preview')}
      onPress={() => setFullPreview(true)}
      testID="preview-full"
    />
  );
}

/** Over the picture: a press plays and pauses. */
export function FullPicture() {
  return (
    <Press
      class="absolute inset-0"
      onPress={() => playing.set(!playing())}
      accessibilityLabel={playing() ? tr('preview.pause') : tr('preview.play')}
      testID="full-picture"
    />
  );
}

/** The strip at the picture's foot. */
export function FullStrip(props: { duration: number }) {
  const jump = signal('');
  return (
    <If when={!playing() || stirred()}>
      <View
        class="absolute inset-x-(--space-5) bottom-(--space-5) gap-(--space-2) rounded-(--radius-lg) bg-surface-container-high px-(--space-6) py-(--space-3) shadow-lg"
        testID="full-strip"
      >
        <View class="flex-row">
          <PlayBar d={props.duration} bare />
        </View>
        <View class="flex-row items-center gap-(--space-3)">
          <IconButton
            icon={playing() ? 'pause' : 'play'}
            label={playing() ? tr('preview.pause') : tr('preview.play')}
            variant="filled"
            onPress={() => playing.set(!playing())}
            testID="full-play"
          />
          <View class="flex-1" />
          <Clock jump={jump()} onJump={jump.set} words />
          <VolumeControl words />
          <IconButton
            icon="minimize-2"
            label={tr('preview.leave_full_screen')}
            hint={`${tr('preview.leave_full_screen')} · Esc`}
            onPress={() => setFullPreview(false)}
            testID="full-leave"
          />
        </View>
      </View>
    </If>
  );
}
