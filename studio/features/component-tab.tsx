// A component's tab: one of the project's components alone, playing on a stage of its own as the Marketplace's 素材预览
// tab plays a Hub component (market-stage.tsx), from component_stage (framed as preview_component frames it, its
// animatable props running from their minimum to their maximum unless its x-moga-preview says otherwise). A double
// click on its card or row in the library, or its open button, opens it (assets-actions.ts open); it is a doc tab
// "component:<tag>", so the header's code button shows its source as text (read_item component), as a layer's tab does.
// Nothing of it is in a composition: the tab has no selection, feedback, crop or comment.
import { View } from 'nsh';
import { op } from '../api';
import { docItem } from '../store';
import { componentTitles } from './tab-look';
import { OwnStage, type StageDoc } from './market-stage';
import type { Player } from './market-player';

type BodyWheel = NonNullable<Parameters<typeof Player>[0]['bodyWheel']>;

/** The component the tab in front shows ('' for any other tab). */
export const componentTab = () => (docItem().startsWith('component:') ? docItem().slice('component:'.length) : '');

export function ComponentStage(props: { tag: string }) {
  // two fingers sideways anywhere in the tab's body move what plays, as in the preview (the player hands its listener)
  let wheel: Parameters<BodyWheel>[0] | null = null;
  const bodyWheel: BodyWheel = (w) => (wheel = w);
  return (
    <View class="flex-1 px-(--space-7) pb-(--space-3)" onWheel={(e: Parameters<Parameters<BodyWheel>[0]>[0]) => wheel?.(e)} testID="component-tab">
      {/* drawn again for each component the tab shows */}
      {((tag: string) => (
        <OwnStage
          // its title, for its tab after the Studio opens again with it
          load={() =>
            op<StageDoc & { title: string }>('component_stage', { tag }).then((r) => (componentTitles.set({ ...componentTitles(), [tag]: r.title }), r))
          }
          title={componentTitles()[tag] ?? tag}
          bodyWheel={bodyWheel}
          testID="component-stage"
        />
      ))(props.tag)}
    </View>
  );
}
