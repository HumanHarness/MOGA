// Ways to begin, on the chat panel while a conversation is empty and a model can answer: 试试案例 opens two starters,
// 了解能做什么 hands the composer a message asking the agent to say what MOGA does, ask what the person wants to learn
// and show it with a tour in their Studio (studio_map, show_in_studio { tour }), and 查看演示教程 starts the onboarding. One starter shows what is hot on the Marketplace (MOGA Hub) as its own cards in a
// row that scrolls sideways: a card's 导入 brings it in as in the Marketplace panel, then the composer is handed the
// start of a message that uses it, and 更多 opens the Marketplace panel; the other hands the composer the
// start of a message and a place to drop or pick the person's own files (documents, pictures, audio, video), which
// come into the project and go along as chips. The work after that is an ordinary conversation, so the agent does it
// with the same operations as from the CLI or MCP.
import { Scroll, View } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { Icon } from '../ui/icon';
import { ListCard, ListRow } from '../ui/list';
import { Button } from '../ui/button';
import { asking, prefill } from '../store';
import { startGuide } from './guide';
import { scoped } from '../scope';
import { reveal } from '../panels';
import { OnlineCard, useOnline, type HubCard } from './online';

/** How many of the Marketplace's packages the starter shows, and how wide each card is in its row. */
const HOT = 8;
const CARD_W = 200;

/** The Marketplace's hottest packages as its own cards, in one row that scrolls sideways: a card's button imports it
 * (or opens a project) exactly as in the Marketplace panel, and once one is in, the composer offers to use it. None
 * while offline. */
function MarketCards() {
  const o = useOnline({
    q: () => '',
    sort: () => 'hot',
    limit: HOT,
    onImported: (c) => prefill.set(tr('starter.market.prefill', { title: c.title })),
  });
  return (
    <View>
      {o.found()?.length ? (
        <Scroll horizontal contentClass="flex-row gap-(--space-2) pb-(--space-1)" testID="starter-market-list">
          <Each of={o.found()!} key={(c: HubCard) => c.name}>
            {(c: () => HubCard) => <OnlineCard o={o} c={c()} width={CARD_W} fill="low" />}
          </Each>
        </Scroll>
      ) : null}
    </View>
  );
}

/** 更多: the Marketplace panel, every package with its own search. */
const openMarket = () => reveal('market');

/** The person sends it as their own words: the agent answers it with studio_map and, once they pick, a tour. */
const learn = () => prefill.set(tr('starter.learn.prefill'));

const useFiles = () => {
  prefill.set(tr('starter.assets.prefill'));
  asking.set(tr('starter.assets.asking'));
};

/** Whether 试试案例 is open, per window: it stays as the person left it from one empty conversation to the next. */
const open = scoped(false);

/** 试试案例 (it opens the two starters, as one list card) and 查看演示教程 (the tour). */
export function Starters() {
  return (
    <View class="items-center gap-(--space-3)" testID="starters-actions">
      <View class="flex-row flex-wrap items-center justify-center gap-(--space-2)">
        <Button
          label={tr('starter.try')}
          icon={open() ? 'chevron-up' : 'chevron-down'}
          variant="tonal"
          size="sm"
          onPress={() => open.set(!open())}
          testID="starters-try"
        />
        <Button label={tr('starter.learn')} icon="lightbulb" variant="text" size="sm" onPress={learn} testID="starters-learn" />
        <Button label={tr('starter.tutorial')} icon="mouse-pointer-click" variant="text" size="sm" onPress={() => startGuide()} testID="starters-tutorial" />
      </View>
      {open() ? (
        <View class="self-stretch" testID="starters">
          <ListCard>
            <ListRow
              index={0}
              count={2}
              icon="flame"
              badge={{ box: 'bg-tertiary-container', ink: 'on-tertiary-container' }}
              headline={tr('starter.market.title')}
              supporting={tr('starter.market.body')}
              wrap
              chips={<MarketCards />}
              trailing={<Button label={tr('starter.market.more')} variant="text" size="sm" onPress={openMarket} testID="starter-market-more" />}
              onPress={openMarket}
              testID="starter-row-market"
              pressID="starter-market"
            />
            <ListRow
              index={1}
              count={2}
              icon="image"
              badge={{ box: 'bg-secondary-container', ink: 'on-secondary-container' }}
              headline={tr('starter.assets.title')}
              supporting={tr('starter.assets.body')}
              wrap
              trailing={<Icon name="chevron-right" size={16} tone="muted-foreground" />}
              onPress={useFiles}
              label={tr('comments.row', { kind: tr('starter.assets.title'), text: tr('starter.assets.body') })}
              testID="starter-row-assets"
              pressID="starter-assets"
            />
          </ListCard>
        </View>
      ) : null}
    </View>
  );
}
