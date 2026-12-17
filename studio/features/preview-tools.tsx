// The preview header's switches that are set now and then, not every minute: how a click on the frame picks
// (pick-mode.tsx), what a drag on it draws, a box or a lasso (preview-pick.tsx), and whether pick boxes show their
// names (pick-labels.tsx). Where the header has room they sit
// in it as icons, at the right before its other tools; where it has not (a narrow preview, an iPad's), they fold into
// one settings button whose panel shows them in words. In compare mode what the compare frames show takes their
// place (compare.tsx CompareScope). The play row under the frame keeps only what plays.
import { signal, Text, View, type JSX } from 'nsh';
import { Popover } from 'nsh/base';
import { t as tr } from 'nsh/i18n';
import { Hint } from '../ui/button';
import { Icon } from '../ui/icon';
import { PickMode, pickMode } from './pick-mode';
import { PickTool, pickTool } from './preview-pick';
import { PickLabels, pickLabels } from './pick-labels';
import { CompareScope } from './compare';
import { CameraTools, cameraTool, hasCamera } from './camera-tool';
import { ZoomMenu } from './preview-zoom';

/** How wide the switches are in the header, side by side (two icon segments each, the labels button, and the gaps
 * between), with a little air: they show inline only when the header's free space holds them. */
const INLINE_W = 360;
/** And the camera tools' four segments beside them, when the composition has a camera. */
const CAMERA_W = 115;

function Section(props: { title: string; children: JSX.Element }) {
  return (
    <View class="gap-(--space-2)">
      <Text class="text-(length:--type-label-large) leading-(--type-label-large-line) font-medium text-foreground">{props.title}</Text>
      {props.children}
    </View>
  );
}

/** The free space of the preview's header, between its title and its tools at the right end, with the switches in it
 * when they fit, else the settings button after it. `on`: the tab shows a frame to pick on. The camera tools show on
 * any composition with a camera (camera-tool.tsx). The button shown takes its
 * width from the free space, so it never makes room for the switches that would take its place: no flicker at the edge. */
export function PreviewTools(props: { on: boolean }) {
  const free = signal(0);
  const open = signal(false);
  const fits = () => free() >= (props.on ? INLINE_W : 0) + (hasCamera() ? CAMERA_W : 0);
  const any = () => props.on || hasCamera();
  // the button is filled while a switch is not as it starts, so a lasso or click-picks-one is never out of sight
  const lit = () => open() || pickMode() !== 'add' || pickTool() !== 'box' || !pickLabels() || cameraTool() !== 'select';
  return (
    <>
      <View class="min-w-0 flex-1 flex-row items-center justify-end" onLayout={(e) => free.set(e.bounds.size.width)} testID="preview-tools-room">
        <If when={any() && fits()}>
          <View class="flex-row items-center gap-(--space-2)" testID="preview-tools-inline">
            <CameraTools on={props.on} />
            <If when={props.on}>
              <PickMode />
              <PickTool />
              <PickLabels />
            </If>
          </View>
        </If>
        {/* in compare mode, in their place: what the frames show (the whole frame, the element alone, an asset alone), in a
        row of its own like the switches, so it sits on the header's middle line */}
        <View class="flex-row items-center">
          <CompareScope />
        </View>
        {/* how far the canvas is zoomed, always in sight (preview-zoom.tsx) */}
        <View class="ml-(--space-2) flex-row items-center">
          <ZoomMenu />
        </View>
      </View>
      <If when={any() && !fits()}>
        <Popover
          open={open()}
          onOpenChange={({ open: o }) => open.set(o)}
          placement="bottom"
          align="end"
          offset={6}
          popupClass="gap-(--space-5) rounded-(--radius) bg-surface-container-highest p-(--space-4) shadow-lg"
          trigger={
            <View
              testID="preview-tools"
              accessibilityLabel={tr('preview.tools')}
              tooltip={<Hint off={open()}>{tr('preview.tools')}</Hint>}
              class={`h-9 w-9 items-center justify-center rounded-(--radius-full) ${lit() ? 'bg-secondary-container' : 'hover:bg-accent'}`}
            >
              <Icon name="settings" size={20} tone={lit() ? 'on-secondary-container' : 'muted-foreground'} />
            </View>
          }
        >
          <View class="gap-(--space-5)" testID="preview-tools-panel">
            <If when={hasCamera() || props.on}>
              <Section title={tr(hasCamera() ? 'preview.camera_tools' : 'preview.tools')}>
                <CameraTools on={props.on} />
              </Section>
            </If>
            <If when={props.on}>
              <Section title={tr('preview.tools_click')}>
                <PickMode words />
              </Section>
              <Section title={tr('preview.tools_drag')}>
                <PickTool words />
              </Section>
              <Section title={tr('preview.tools_labels')}>
                <PickLabels words />
              </Section>
            </If>
          </View>
        </Popover>
      </If>
    </>
  );
}
