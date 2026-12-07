// Bake, then play (bake-buffer.ts): the round button beside play, where the preview bakes. Pressed, it bakes the seconds
// from the playhead on and plays once they are; meanwhile a ring round it fills as they bake and its icon stops it.
// It changes nothing around it (no note over the preview), so nothing moves while it waits.
import { View } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { WEB } from '../api';
import { IconButton } from '../ui/button';
import { CircularProgress } from '../ui/progress';
import { composition } from '../store';
import { bakedShare, bakeThenPlay, waiting } from './bake-buffer';

export function BakePlayButton() {
  if (WEB) return null;
  return (
    <View class="h-10 w-10" testID="bake-play-box">
      <IconButton
        icon={waiting() ? 'square' : 'flame'}
        label={waiting() ? tr('preview.bake_play_stop') : tr('preview.bake_play')}
        hint={waiting() ? tr('preview.bake_play_stop') : tr('preview.bake_play_hint')}
        variant="tonal"
        onPress={() => bakeThenPlay(composition())}
        testID="bake-play"
      />
      <If when={waiting()}>
        <View class="absolute inset-0" style={{ pointerEvents: 'none' }}>
          <CircularProgress value={bakedShare} size={40} hold testID="bake-play-ring" />
        </View>
      </If>
    </View>
  );
}
