// A test-only entry: the 素材预览 tab's player (features/market-player.tsx) with a 10 s clock of its own and a plain
// block for a clip, in a room taller than the frame, so a drag, a tap and the play bar can be driven headless with no
// Hub (market-player.test.tsx). It shows where the clock is and whether it plays.
import { mount, Text, View } from 'nsh';
import { ownTime, Player } from '../features/market-player';

const ROOM_WIDTH = 560;

function Room() {
  const own = ownTime({ length: 10, playing: false });
  return (
    <View class="flex-1 gap-(--space-3) p-(--space-7)" testID="body">
      {/* narrower than its height takes, so the frame leaves room under it */}
      <View class="flex-1" style={{ width: ROOM_WIDTH }}>
        <Player time={own.time} aspect={16 / 9} title="demo" testID="market-preview">
          <View class="absolute inset-0 bg-primary-container" />
        </Player>
      </View>
      <Text class="tabular-nums text-foreground" testID="at">{`at ${own.at().toFixed(2)}`}</Text>
      <Text class="text-foreground" testID="state">
        {own.playing() ? 'playing' : 'paused'}
      </Text>
    </View>
  );
}

mount(() => <Room />);
