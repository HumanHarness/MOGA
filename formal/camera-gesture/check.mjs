// Model-checks formal/camera-gesture/CameraGesture.tla with TLC (formal/tlc.mjs): the preview's camera tools under the
// hand (studio/features/camera-tool.tsx), once with the code's protections and once with each turned off.
import { fileURLToPath } from 'node:url';
import { check } from '../tlc.mjs';

check(fileURLToPath(new URL('.', import.meta.url)), 'CameraGesture', {
  // the code: a middle pan ends as the pointer leaves the frame, and a drag still on ends before another begins
  CameraGesture: 'pass',
  // before #1801: the middle button let go away from the frame left the pan on and the camera drawn moved
  NoEndOnLeave: 'NothingLeftHeld violated',
  // before #1801: a left press during a middle pan began a drag over it, holding the old drag's camera and time
  NoEndBeforeBegin: 'HeldIsDrag violated',
  Before: 'NothingLeftHeld violated',
});
