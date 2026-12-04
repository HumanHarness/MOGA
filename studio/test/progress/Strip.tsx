// The linear and circular progress indicators and the progress button alone, their value stepping as an export reports
// it, to watch or film how they move: `nsh run --target web --port 8811 test/progress/Strip.tsx`, then record the page
// (Playwright's recordVideo, light and dark) and pull its frames with ffmpeg.
import { mount, signal, View } from 'nsh';
import { CircularProgress, LinearProgress } from '../../ui/progress';
import { ProgressButton } from '../../ui/button';

const value = signal(0.1);
// an export's steps: a few a second, some large
const STEPS = [0.1, 0.18, 0.31, 0.62, 0.66, 0.74, 0.9, 1];
// over and over: the last step is held a moment, then a new run starts again from the first
let i = 0;
setTimeout(function next() {
  i = (i + 1) % STEPS.length;
  value.set(STEPS[i]);
  setTimeout(next, i === STEPS.length - 1 ? 900 : 500);
}, 500);
mount(() => (
  <View class="flex-1 gap-(--space-4) bg-surface-container-low p-(--space-4)" testID="strip">
    <LinearProgress value={() => value()} testID="bar" />
    <View class="flex-row items-center gap-(--space-3)">
      <CircularProgress size={22} value={() => value()} />
      <View class="flex-1">
        <ProgressButton
          label="Open"
          icon="download"
          running
          value={() => value()}
          status={`${Math.round(value() * 100)}%`}
          cancelLabel="Stop"
          onPress={() => {}}
          onCancel={() => {}}
        />
      </View>
    </View>
  </View>
));
