import { Scroll, Text, View } from 'nsh';
import { activeTab, composition, timeline } from '../store';
import { TsxInspector } from './tsx-nodes';
import { adjustable, valueFocus } from './adjusted';
import { layerFocus, openGroup } from './layer-focus';
import { ElementValues } from './param-rows';
import { ElementTiming } from './element-timing';
import { pickedTrack, TrackSettings } from './preview-track';

export function PropertyBody() {
  const focus = () => (openGroup() === null ? layerFocus() : adjustable());
  const item = () => {
    const id = focus()?.layer;
    if (!id) return;
    const tl = timeline();
    return tl?.tracks.flatMap((t) => t.parts).find((p) => p.layer === id) ?? tl?.compositions?.find((g) => g.id === id);
  };
  const title = () => pickedTrack()?.name ?? pickedTrack()?.label ?? focus()?.layer ?? composition();
  return (
    <If when={activeTab()?.kind === 'composition' || !!layerFocus()} else={<TsxInspector />}>
      <Scroll class="flex-1 min-h-0" contentClass="gap-(--space-2) pb-(--space-2)" testID="composition-inspector">
        <Text class="truncate font-medium text-foreground text-(length:--type-body-medium)">{title()}</Text>
        <If
          when={pickedTrack()}
          else={
            <>
              <If
                when={item()}
                else={
                  <If when={!focus() && timeline()}>
                    <Text class="tabular-nums text-muted-foreground text-(length:--type-body-small)">
                      {timeline()?.width} × {timeline()?.height} · {timeline()?.fps} fps · {timeline()?.duration} s
                    </Text>
                  </If>
                }
              >
                {(r) => (
                  <ElementTiming element={focus()!.layer} start={r().start} end={r().end} sound={'sound' in r() && !!(r() as { sound?: boolean }).sound} />
                )}
              </If>
              <If when={valueFocus() && (focus() || valueFocus()?.layer.endsWith('@camera'))}>
                <ElementValues id={valueFocus()!.layer} />
              </If>
            </>
          }
        >
          <TrackSettings />
        </If>
      </Scroll>
    </If>
  );
}
export function PropsPane() {
  return (
    <View class="min-h-0 flex-1 px-(--space-5) pb-(--space-5)" testID="tsx-props">
      <PropertyBody />
    </View>
  );
}
