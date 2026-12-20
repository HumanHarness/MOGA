// studio/features/edge-follow-state.ts, studio/features/timeline-edge-follow.tsx and studio/features/held-timing.ts
import { check } from '../tlc.mjs';

check(import.meta.dirname, 'EdgeFollow', {
  EdgeFollow: 'pass',
  Before: 'Playhead violated',
  SaveHold: 'Preference violated',
});
