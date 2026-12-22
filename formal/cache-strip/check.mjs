// studio/features/cache-strip.ts checks replies from ops/engine-baked.ts before painting studio/features/timeline-range.tsx.
// studio/features/native-stage.tsx binds each sample from studio/ext/moga-native/src/stage.rs to studio/features/cache-state.ts.
import { fileURLToPath } from 'node:url';
import { check } from '../tlc.mjs';

const here = fileURLToPath(new URL('.', import.meta.url));
check(here, 'CacheStrip', { CacheStrip: 'pass', StaleReply: 'Evidence violated' });
