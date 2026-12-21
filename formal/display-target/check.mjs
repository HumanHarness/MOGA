// Display targets in engine/src/playback.rs and studio/ext/moga-native/src/stage.rs.
// engine/src/playback/targets.rs exercises the same clock changes against Playback.
import { fileURLToPath } from 'node:url';
import { check } from '../tlc.mjs';

const here = fileURLToPath(new URL('.', import.meta.url));
check(here, 'DisplayTarget', { DisplayTarget: 'pass', Unguarded: 'Safe violated' });
