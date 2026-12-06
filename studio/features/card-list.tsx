// A grid of cards (or a column of rows) that only makes what is near the screen: nsh's virtualized List, laid out at
// its full length in the scroll view around it (viewport "parent"), as many columns as fit the width it has. The
// library, the Marketplace and the library's 在线 list their cards in one, so two thousand pictures cost what the few
// on screen do.
import { List, signal, View, type JSX } from 'nsh';
import { bind } from '../scope';

/** The gap between cards, across and down (--space-3). */
export const CARD_GAP = 8;

/** How many cards of at least `min` fit across `width`, and how wide each is (a pixel spare, so rounding never pushes
 * the last card of a row onto the next). */
export function fit(width: number, min: number) {
  const cols = Math.max(1, Math.floor((width + CARD_GAP) / (min + CARD_GAP)));
  return { cols, w: Math.floor((width - CARD_GAP * (cols - 1)) / cols) - 1 };
}

/**
 * The cards of `items`, each `card(item, width)`. A List reuses its cells: the one that showed an item is given
 * another as the list scrolls, so each card is made for one item and made again when its cell gets another one (or
 * a changed copy of it), and what a card keeps (its signals, its menu, its refs) is always its own item's. `same`
 * keeps a card across changes of its item instead, while it is the same thing (an import, whose bar glides on).
 * What a card shows as picked, playing or importing is kept by key outside it, so it survives the card.
 */
export function CardList<T>(props: {
  items: readonly T[];
  /** The item's identity: changes are matched by it, so a card that stays keeps its place. */
  keyOf: (t: T) => string;
  /** The narrowest a card may be; 0: one column, full width (rows). */
  min: number;
  /** About how tall a card `w` wide is, for the rows not measured yet. */
  height: (w: number) => number;
  same?: (t: T) => unknown;
  /** The gap between cards (CARD_GAP), or between rows. */
  gap?: number;
  /** The end is about a screen away: the next page. */
  onLoadMore?: () => void;
  testID?: string;
  card: (t: () => T, width: () => number) => JSX.Element;
}) {
  const width = signal(0);
  const at = () => (props.min ? fit(width(), props.min) : { cols: 1, w: width() });
  const w = () => at().w;
  return (
    <View onLayout={bind((e) => width.set(e.bounds.size.width))} testID={props.testID}>
      <If when={width() > 0}>
        <List
          viewport="parent"
          each={props.items}
          keyExtractor={(t: T) => props.keyOf(t)}
          numColumns={at().cols}
          estimatedItemSize={props.height(w())}
          contentStyle={{ gap: props.gap ?? CARD_GAP }}
          onLoadMore={props.onLoadMore}
        >
          {(t: () => T) => (
            <Each of={[t()]} key={props.same ? (x: T) => props.same!(x) : undefined}>
              {(x: () => T) => props.card(x, w)}
            </Each>
          )}
        </List>
      </If>
    </View>
  );
}
