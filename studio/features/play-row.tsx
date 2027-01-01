// The controls under the play bar, on one line: play and what is said at the left, where the playhead is and how it is
// heard at the right. Where they do not all fit at full size, 批注 and 发送, the clock and the volume drop their words
// together; a row too narrow even then puts the right group on a line of its own. Split from preview.tsx.
import { computed, signal, View, type JSX } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { IconButton } from '../ui/button';
import { noteOn, playing, shownComposition } from '../store';
import { comparing } from './compare';
import { CurveToggle } from './curve-area';
import { NoteButtons } from './item-notes';
import { SnapToggle } from './param-keys';
import { PlayOptions } from './play-options';
import { Clock } from './preview-clock';
import { ready } from './preview-stage';
import { viewOnlyNow } from './read-only';
import { tsxShown } from './stage-page';
import { TakeButton, type pointerTake } from './take-pad';
import { VolumeControl } from './volume';

/** Between groups, one with nothing in it too: --space-3, and --space-2 with their words dropped. */
const GAP = 8;

export function PlayRow(props: { take: ReturnType<typeof pointerTake> }) {
  const jump = signal('');
  const row = signal(0);
  // each group at its full size: one whose words are dropped keeps the width it had with them, or dropping them would
  // at once make room for them again (as ui/header-fit.ts)
  const widths = { play: signal(0), notes: signal(0), values: signal(0), clock: signal(0), volume: signal(0), options: signal(0) };
  const worded = new Set<keyof typeof widths>(['notes', 'clock', 'volume']);
  const full = computed(() => Object.values(widths).reduce((sum, w) => sum + w() + GAP, -GAP));
  const words = computed(() => !row() || full() <= row());
  const gap = () => (words() ? 'gap-(--space-3)' : 'gap-(--space-2)');
  const group = (name: keyof typeof widths, children: JSX.Element) => (
    <View
      class={`shrink-0 flex-row items-center ${gap()}`}
      onLayout={(e) => {
        if (words() || !worded.has(name)) widths[name].set(e.bounds.size.width);
      }}
    >
      {children}
    </View>
  );
  return (
    <View class={`flex-row flex-wrap items-center ${gap()}`} onLayout={(e) => row.set(e.bounds.size.width)} testID="tool-row">
      <View class={`shrink-0 flex-row items-center ${gap()}`} onStartShouldSetResponder={() => true} testID="tool-row-start">
        {group(
          'play',
          <>
            <IconButton
              icon={playing() ? 'pause' : 'play'}
              label={playing() ? tr('preview.pause') : tr('preview.play')}
              variant="filled"
              onPress={() => playing.set(!playing())}
              testID="play"
            />
            <If when={tsxShown() && !comparing() && ready()}>
              <TakeButton tool={props.take} />
            </If>
          </>,
        )}
        {/* nothing to say on a project this device only views (a link's view, a reader) */}
        <If when={!viewOnlyNow()}>{group('notes', <NoteButtons words={words()} comment={!!(shownComposition() || noteOn())} />)}</If>
      </View>
      <View class="grow flex-row items-center justify-end" testID="tool-row-rest">
        <View class={`flex-row flex-wrap items-center justify-end ${gap()}`} onStartShouldSetResponder={() => true}>
          {/* keyframes over the track: snapping time to them on and off (param-keys.tsx), and the curve area under it
              opened and shut (curve-area.tsx) */}
          {group(
            'values',
            <>
              <SnapToggle />
              <CurveToggle />
            </>,
          )}
          {group('clock', <Clock jump={jump()} onJump={jump.set} words={words()} />)}
          {/* how loud it is heard here (never what is exported), then how it plays */}
          {group('volume', <VolumeControl words={words()} />)}
          {group('options', <PlayOptions />)}
        </View>
      </View>
    </View>
  );
}
