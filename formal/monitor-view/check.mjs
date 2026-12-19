// The preview's display view: studio/features/monitor-view.tsx `choose`, ops/colour-views.ts `previewView` as the loader
// asks it (server/http.ts), and studio/ext/moga-native/src/stage.rs `take_loaded` and `restamp`, whose test
// `frames_are_kept_apart_by_the_display_view` runs seeded choices through the same steps.
import { fileURLToPath } from 'node:url';
import { check } from '../tlc.mjs';

const here = fileURLToPath(new URL('.', import.meta.url));
check(here, 'MonitorView', {
  MonitorView: 'pass',
  // frames kept under the project's files alone: those of the view before are shown after the switch
  OneStamp: 'MemoryIsTheViews violated',
  OneStampDisk: 'temporal violated',
  // a choice that loads nothing leaves the preview on the view before
  NoLoad: 'temporal violated',
  // a superseded load's answer installed last
  TakesOld: 'temporal violated',
});
