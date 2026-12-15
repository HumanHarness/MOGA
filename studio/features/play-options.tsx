// How the preview plays, at the right end of its control row: how loud it is heard here (volume.tsx), real time or
// every frame on the native stage (#1534), then the loop button. Split from preview.tsx.
import { t as tr } from 'nsh/i18n';
import { IconButton } from '../ui/button';
import { choosePace, looping, realTime } from './preview-stage';
import { nativePreview, supportsNativePreview } from './preview-quality';
import { stagePage } from './stage-page';
import { VolumeControl } from './volume';

export function PlayOptions() {
  return (
    <>
      <VolumeControl />
      {/* on: a track that cannot keep up holds its picture and the clock goes on; off: every frame is drawn, falling
          behind the clock rather than skip one. A track composition starts on, a layer composition off */}
      <If when={supportsNativePreview && nativePreview() && stagePage() === 'engine-stage'}>
        <IconButton
          icon="timer"
          label={realTime() ? tr('preview.real_time_off') : tr('preview.real_time_on')}
          variant={realTime() ? 'tonal' : 'standard'}
          onPress={() => choosePace(!realTime())}
          testID="real-time"
        />
      </If>
      {/* off: playing stops at the end; on: it starts again from the beginning */}
      <IconButton
        icon="repeat"
        label={looping() ? tr('preview.loop_off') : tr('preview.loop_on')}
        variant={looping() ? 'tonal' : 'standard'}
        onPress={() => looping.set(!looping())}
        testID="loop"
      />
    </>
  );
}
