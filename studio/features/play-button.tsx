// The preview's play button: play and pause, and while playing waits for frames it has not drawn yet (it never skips
// one: runtime/pace.ts), a ring turning around it, as WeftCut shows its own wait in the play button
// (apps/desktop/src/renderer/app/PreviewSection.tsx). Split from preview.tsx.
import { View } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { IconButton } from '../ui/button';
import { CircularProgress } from '../ui/progress';
import { playing } from '../store';
import { buffering } from './preview-stage';

export function PlayButton() {
  return (
    <View class="relative items-center justify-center">
      <IconButton
        icon={playing() ? 'pause' : 'play'}
        label={playing() ? tr(buffering() ? 'preview.pause_buffering' : 'preview.pause') : tr('preview.play')}
        variant="filled"
        onPress={() => playing.set(!playing())}
        testID="play"
      />
      {/* 56 px around the 40 px button: the ring's stroke clear of its edge */}
      <If when={buffering()}>
        <View class="pointer-events-none absolute" style={{ left: -8, top: -8 }}>
          <CircularProgress size={56} testID="play-buffering" />
        </View>
      </If>
    </View>
  );
}
