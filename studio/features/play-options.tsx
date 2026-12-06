// How the preview plays, beside its clock: the loop button, and the listening volume (volume.tsx). Split from
// preview.tsx.
import { t as tr } from 'nsh/i18n';
import { IconButton } from '../ui/button';
import { looping } from './preview-stage';
import { VolumeControl } from './volume';

export function PlayOptions() {
  return (
    <>
      {/* off: playing stops at the end; on: it starts again from the beginning */}
      <IconButton
        icon="repeat"
        label={looping() ? tr('preview.loop_off') : tr('preview.loop_on')}
        variant={looping() ? 'tonal' : 'standard'}
        onPress={() => looping.set(!looping())}
        testID="loop"
      />
      <VolumeControl />
    </>
  );
}
