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

import { CameraTools, cameraTool, hasCamera } from './camera-tool';
import { canDraw } from './pen-tool';
import { PenStyleButton } from './pen-style';

function Section(props: { title: string; children: JSX.Element }) {
  return (
    <View class="gap-(--space-2)">
      <Text class="text-(length:--type-label-large) leading-(--type-label-large-line) font-medium text-foreground">{props.title}</Text>
      {props.children}
    </View>
  );
}

export function PreviewTools(props: { on: boolean; compact?: boolean }) {
  const open = signal(false);
  // the button is filled while a switch is not as it starts, so a lasso or click-picks-one is never out of sight
  const lit = () => open() || pickMode() !== 'add' || pickTool() !== 'box' || !pickLabels() || cameraTool() !== 'select';
  return (
    <>
      <If when={!props.compact}>
        <View class="flex-row items-center gap-(--space-2)" testID="preview-tools-inline">
          <CameraTools on={props.on} />
          <If when={props.on}>
            <PenStyleButton />
            <PickMode />
            <PickTool />
            <PickLabels />
          </If>
        </View>
      </If>
      <If when={props.compact}>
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
          <PreviewToolOptions on={props.on} />
        </Popover>
      </If>
    </>
  );
}

export function PreviewToolOptions(props: { on: boolean }) {
  return (
    <View class="gap-(--space-5)" testID="preview-tools-panel">
      <If when={hasCamera() || (props.on && canDraw())}>
        <Section title={tr(hasCamera() ? 'preview.camera_tools' : 'preview.tools')}>
          <CameraTools on={props.on} />
        </Section>
      </If>
      <If when={props.on}>
        <PenStyleButton />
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
  );
}
