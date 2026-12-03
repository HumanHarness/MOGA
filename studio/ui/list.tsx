// M3 Expressive list cards: a list whose rows are cards of their own, joined by a 2 px gap. The group reads as one
// shape: the first row's top and the last row's bottom take the large corner, and where two rows meet the corners are
// small, so each row is still its own card. A row is a leading badge, a headline, supporting text, a line of chips and
// trailing actions; pressing it does the row's main thing.
import { Text, View, type JSX } from 'nsh';
import { Button as Press } from 'nsh/base';
import { Icon, type IconName, type Tone } from './icon';
import { spot } from './spot';

/** The corners of a row by its place in the list: the outer corners large, the joins small. */
export function cornersOf(i: number, n: number, joined = false) {
  const top = i === 0 ? 'rounded-t-(--radius-lg)' : 'rounded-t-(--radius-xs)';
  // a row with something opened under it meets it with small corners, as a split button's halves do
  const bottom = i === n - 1 && !joined ? 'rounded-b-(--radius-lg)' : 'rounded-b-(--radius-xs)';
  return `${top} ${bottom}`;
}

/** Rows as cards joined into one: give each row its place with `cornersOf` (ListRow does). */
export function ListCard(props: { children: JSX.Element; testID?: string }) {
  return (
    <View class="gap-(--space-1)" testID={props.testID}>
      {props.children}
    </View>
  );
}

/** The fill of a row: raised on a container-low surface (a chat), highest on a container surface (a side panel). */
type Fill = 'high' | 'highest';
const FILL: Record<Fill, string> = { high: 'bg-surface-container-high', highest: 'bg-surface-container-highest' };

export function ListRow(props: {
  index: number;
  count: number;
  icon?: IconName;
  /** A mark drawn in the badge in place of the icon (a brand's). */
  mark?: JSX.Element;
  /** The badge's fill and ink: the kind of thing, or its state. */
  badge?: { box: string; ink: Tone };
  headline: string;
  supporting?: string;
  /** The supporting text runs onto more lines rather than being cut (a sentence that says what the row does). */
  wrap?: boolean;
  /** Chips under the text, as wide as the row: states, what it is for. */
  chips?: JSX.Element;
  /** Buttons at the end of the row. */
  trailing?: JSX.Element;
  onPress?: () => void;
  selected?: boolean;
  dim?: boolean;
  /** Something opens under the row (its settings): the row's lower corners are small where the two meet. */
  joined?: boolean;
  fill?: Fill;
  label?: string;
  testID?: string;
  pressID?: string;
}) {
  const shape = () => cornersOf(props.index, props.count, props.joined);
  const badge = () => props.badge ?? { box: 'bg-secondary-container', ink: 'on-secondary-container' as Tone };
  return (
    <View
      class={`gap-(--space-2) ${shape()} ${props.selected ? 'bg-secondary-container' : FILL[props.fill ?? 'high']} py-(--space-3) pr-(--space-3)`}
      testID={props.testID}
    >
      <View class="flex-row items-start gap-(--space-1)">
        <Press
          ref={spot(props.pressID, () => props.onPress)}
          onPress={props.onPress}
          selected={props.selected}
          accessibilityLabel={props.label ?? props.headline}
          class={`flex-1 flex-row items-start gap-(--space-4) rounded-(--radius) py-(--space-1) pl-(--space-4) pr-(--space-2) ${props.dim ? 'opacity-80' : ''}`}
          testID={props.pressID}
        >
          <View class={`h-8 w-8 items-center justify-center rounded-(--radius-full) ${badge().box}`}>
            {props.mark ?? (props.icon ? <Icon name={props.icon} size={16} tone={badge().ink} /> : null)}
          </View>
          <View class="min-w-0 flex-1 gap-(--space-2)">
            <View class="gap-0">
              <Text class="truncate text-(length:--type-body-medium) leading-(--type-body-medium-line) font-medium text-foreground">{props.headline}</Text>
              {props.supporting ? (
                <Text
                  class={`${props.wrap ? '' : 'truncate '}tabular-nums text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground`}
                >
                  {props.supporting}
                </Text>
              ) : null}
            </View>
          </View>
        </Press>
        {props.trailing ? <View class="flex-row items-center pt-(--space-1)">{props.trailing}</View> : null}
      </View>
      {/* the chips run from the text's edge (under the badge's column) to the row's end, under the trailing buttons too, so a long
          one wraps only when the row is full */}
      {props.chips ? (
        <View class={`flex-row gap-(--space-4) pl-(--space-4) ${props.dim ? 'opacity-80' : ''}`}>
          <View class="w-8" />
          <View class="min-w-0 flex-1">{props.chips}</View>
        </View>
      ) : null}
    </View>
  );
}
