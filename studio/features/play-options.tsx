// How the preview plays, at the right end of its control row: how loud it is heard here (volume.tsx), then the loop
// button. Split from preview.tsx.
import { t as tr } from 'nsh/i18n';
import { IconButton } from '../ui/button';
import { looping } from './preview-stage';
import { VolumeControl } from './volume';

export function PlayOptions() {
  return (
    <>
      <VolumeControl />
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
