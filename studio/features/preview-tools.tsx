import { signal, Text, View, type JSX } from 'nsh';
import { Popover } from 'nsh/base';
import { t as tr } from 'nsh/i18n';
import { Hint } from '../ui/button';
import { Icon } from '../ui/icon';
import { PickMode, pickMode } from './pick-mode';
import { PickTool, pickTool } from './preview-pick';
import { PickLabels, pickLabels } from './pick-labels';
import { AxisSpaceSwitch, axisSpace } from './axis-space';
import { seeing, viewable } from './viewpoint';
import { ViewpointSwitch } from './viewpoint-view';

import { CameraTools, cameraTool, hasCamera } from './camera-tool';

import { PenStyleButton, showPenStyle } from './pen-style';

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
  const lit = () =>
    open() ||
    pickMode() === 'add' ||
    pickTool() === 'lasso' ||
    !pickLabels() ||
    axisSpace() === 'local' ||
    seeing() !== 'camera' ||
    !['select', 'pen', 'shape'].includes(cameraTool());
  return (
    <View class="flex-row items-center gap-(--space-2)" testID="preview-tools-inline">
      <View>
        <CameraTools on={props.on} compact={props.compact} />
      </View>
      <If when={props.on && showPenStyle()}>
        <PenStyleButton compact={props.compact} />
      </If>
      <If when={!props.on || !showPenStyle() || (cameraTool() !== 'pen' && cameraTool() !== 'shape')}>
        <Popover
          open={open()}
          onOpenChange={({ open: o }) => open.set(o)}
          placement="bottom"
          align="start"
          offset={6}
          popupClass="gap-(--space-5) rounded-(--radius) bg-surface-container-highest p-(--space-4) shadow-lg"
          trigger={
            <View
              testID="preview-tools"
              accessibilityLabel={tr('preview.tools')}
              tooltip={<Hint off={open()}>{tr('preview.tools')}</Hint>}
              class={`size-8 items-center justify-center rounded-(--radius-full) ${lit() ? 'bg-secondary-container' : 'hover:bg-accent'}`}
            >
              <Icon name="settings" size={16} tone={lit() ? 'on-secondary-container' : 'muted-foreground'} />
            </View>
          }
        >
          <PreviewToolOptions on={props.on} />
        </Popover>
      </If>
    </View>
  );
}

export function PreviewToolOptions(props: { on: boolean; folded?: boolean }) {
  return (
    <View class="gap-(--space-4)" testID="preview-tools-panel">
      <If when={props.folded && props.on}>
        <CameraTools on />
        <PenStyleButton />
      </If>
      <If when={hasCamera()}>
        <Section title={tr('preview.camera_tools')}>
          <CameraTools on={props.on} camera />
        </Section>
      </If>
      <If when={viewable()}>
        <Section title={tr('preview.viewpoint')}>
          <ViewpointSwitch />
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
        <Section title={tr('preview.tools_axes')}>
          <AxisSpaceSwitch />
        </Section>
      </If>
    </View>
  );
}
