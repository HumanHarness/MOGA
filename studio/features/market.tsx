// The Marketplace panel: MOGA Hub's packages, hottest first, with a search of its own; its rail switch opens it
// straight away, where the library's 在线 section is a scope switch away. Browsing and importing need no account
// (signing in is for publishing), so it works signed out.
import { Scroll, signal, View } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { TextField } from '../ui/field';
import { registerPanel } from '../panels';
import { onScope } from '../scope';
import { OnlinePane } from './online';

export function MarketPane() {
  const query = signal('');
  return (
    <View class="flex-1 gap-(--space-2)" testID="market">
      <View class="px-(--space-4)">
        <TextField
          value={query()}
          onChange={query.set}
          onEscape={() => query.set('')}
          label={tr('market.search')}
          placeholder={tr('market.search_placeholder')}
          testID="market-search"
        />
      </View>
      <Scroll class="flex-1" contentClass="px-(--space-4) pb-(--space-4)" testID="market-list">
        <OnlinePane q={query} sort="hot" />
      </Scroll>
    </View>
  );
}

// right after the library on the rail: the Hub's packages, a press away
onScope(() =>
  registerPanel({
    id: 'market',
    get title() {
      return tr('panel.market');
    },
    icon: 'store',
    place: 'side',
    order: 22,
    render: () => <MarketPane />,
  }),
);
