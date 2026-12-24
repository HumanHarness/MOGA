// Display targets in engine/src/playback.rs and studio/ext/moga-native/src/stage.rs.
// engine/src/playback/targets.rs exercises the same clock changes against Playback, and stage.rs
// `a_prediction_a_little_off_shows_no_frame_early_or_late` the refreshes against the stage.
import { fileURLToPath } from 'node:url';
import { check } from '../tlc.mjs';

const here = fileURLToPath(new URL('.', import.meta.url));
check(here, 'DisplayTarget', { DisplayTarget: 'pass', Unguarded: 'Safe violated' }, [
  { module: 'Refresh', expect: { Refresh: 'pass', RefreshEach: 'pass', AtItsStart: 'Even violated', FromAnyDraw: 'Even violated' } },
]);
