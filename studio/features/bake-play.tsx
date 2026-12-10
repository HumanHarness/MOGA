// Bake, then play (bake-buffer.ts): the round button beside play, where the preview bakes. Pressed, it bakes the seconds
// from the playhead on and plays once they are; meanwhile a ring round it fills as they bake and its icon stops it.
// It changes nothing around it (no note over the preview), so nothing moves while it waits: how many seconds are
// baked shows at the start of the row's right group, in room it already has (BakeCount).
import { Text, View } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { BAKES } from '../api';
import { IconButton } from '../ui/button';
import { CircularProgress } from '../ui/progress';
import { composition } from '../store';
import { bakeCount, bakedShare, bakeThenPlay, stalling, waiting } from './bake-buffer';
import { bakeView } from './bake-status';
import { frameOwed } from './frame-owed';

export function BakePlayButton() {
  if (!BAKES) return null;
  return (
    <View class="h-10 w-10" testID="bake-play-box">
      <IconButton
        disabled={!bakeView().key}
        icon={waiting() ? 'square' : 'flame'}
        label={waiting() ? tr('preview.bake_play_stop') : tr('preview.bake_play')}
        hint={waiting() ? tr('preview.bake_play_stop') : stalling() ? tr('preview.bake_stall_hint') : tr('preview.bake_play_hint')}
        // filled: playing stalls on seconds not baked, or the frame at the playhead is still to be drawn (frameOwed)
        variant={stalling() || frameOwed() ? 'filled' : 'tonal'}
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

/** "12 / 55 s": the seconds bake, then play has baked and the seconds it waits for, while it waits; while playing stalls
 * on seconds not baked yet, why ("Not baked yet"). Laid over the room
 * at the left of the row's right group, and only where that room fits it (`room`), so showing it moves nothing;
 * elsewhere the ring alone shows how far it is. */
export function BakeCount(props: { room: boolean }) {
  return (
    <If when={BAKES && props.room && (bakeCount() || stalling())}>
      <View class="absolute left-0 top-0 bottom-0 justify-center pl-(--space-1)" style={{ pointerEvents: 'none' }}>
        <Text
          class="tabular-nums text-(length:--type-label-medium) leading-(--type-label-medium-line) font-medium text-muted-foreground line-clamp-1"
          testID={bakeCount() ? 'bake-count' : 'bake-stall'}
        >
          {bakeCount() ? tr('preview.bake_count', { done: bakeCount()?.done ?? 0, total: bakeCount()?.total ?? 0 }) : tr('preview.bake_stall')}
        </Text>
      </View>
    </If>
  );
}
