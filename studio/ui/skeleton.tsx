// Where something fetched will be, while it is on its way: tonal blocks the size of what comes, so the page keeps its
// shape and nothing jumps when it arrives. Still, not shimmering: a shimmer is a frame drawn every 16 ms on the main
// thread (the web version's too) on the very screens that should open calm.
import { View } from 'nsh';
import { concentric } from './shape';

/** A block of the given height (px) and width (px or a share of the row; default the row). */
export function Bone(props: { h: number; w?: number | `${number}%`; round?: boolean; class?: string }) {
  return (
    <View
      class={`bg-surface-container-highest ${props.round ? 'rounded-(--radius-full)' : 'rounded-(--radius-sm)'} ${props.class ?? ''}`}
      style={{ height: props.h, width: props.w ?? '100%' }}
    />
  );
}

/** A list row being fetched: an icon's square, a title and a line under it (the start screen's project rows). */
export function RowSkeleton(props: { testID?: string }) {
  return (
    <View class="flex-row items-center gap-(--space-3) px-(--space-3) py-(--space-2)" testID={props.testID}>
      <View class="h-8 w-8 rounded-(--radius) bg-surface-container-highest" />
      <View class="flex-1 gap-(--space-2)">
        <Bone h={12} w="45%" />
        <Bone h={10} w="70%" />
      </View>
    </View>
  );
}

const CARD_PAD = 'space-3';
const PICTURE_RADIUS = concentric('radius-lg', CARD_PAD);

/** A card being fetched: a 16:9 picture, a title, a line (the Marketplace's cards). */
export function CardSkeleton(props: { class?: string; width?: number; testID?: string }) {
  return (
    <View
      class={`gap-(--space-2) rounded-(--radius-lg) bg-surface-container p-(--space-3) ${props.class ?? ''}`}
      style={props.width ? { width: props.width } : undefined}
      testID={props.testID}
    >
      <View class="bg-surface-container-highest" style={{ aspectRatio: 16 / 9, borderRadius: PICTURE_RADIUS }} />
      <Bone h={12} w="60%" />
      <Bone h={10} w="80%" />
      <View class="flex-row justify-end pt-(--space-1)">
        <Bone h={32} w={112} round />
      </View>
    </View>
  );
}
