// Ways to begin, on the chat panel while a conversation is empty and a model can answer: 试试案例 opens two starters,
// and 查看演示教程 starts the tour. One starter lists what is hot on the Marketplace (MOGA Hub): a package pressed comes
// into the project and the composer is handed the start of a message that uses it, and 更多 opens the Marketplace panel; the other hands the composer the
// start of a message and a place to drop or pick the person's own files (documents, pictures, audio, video), which
// come into the project and go along as chips. The work after that is an ordinary conversation, so the agent does it
// with the same operations as from the CLI or MCP.
import { signal, View } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { Icon } from '../ui/icon';
import { ListCard, ListRow } from '../ui/list';
import { Chip } from '../ui/chip';
import { Button } from '../ui/button';
import { op } from '../api';
import { asking, prefill } from '../store';
import { startGuide } from './guide';
import { scoped } from '../scope';
import { reveal } from '../panels';
import { importHubCard, type HubCard } from './online';

/** How many of the Marketplace's packages the starter shows. */
const HOT = 4;

/** The Marketplace's hottest packages, or its most downloaded while nothing is hot this week; none while offline. */
async function hot(): Promise<HubCard[]> {
  for (const sort of ['hot', 'downloads'])
    try {
      const r = await op<{ packages: HubCard[] }>('hub_search', { query: '', limit: HOT, sort });
      if (r.packages.length) return r.packages;
    } catch {
      return [];
    }
  return [];
}

/** The Marketplace's hot packages as chips: one pressed comes into the project, then the composer offers to use it. */
function MarketChips() {
  const cards = signal<HubCard[] | null>(null);
  const importing = signal('');
  void hot().then(cards.set);
  const use = async (c: HubCard) => {
    if (importing()) return;
    importing.set(c.name);
    try {
      if (c.imported || (await importHubCard(c))) prefill.set(tr('starter.market.prefill', { title: c.title }));
    } finally {
      importing.set('');
    }
  };
  return (
    <View class="flex-row flex-wrap gap-(--space-2)" testID="starter-market-list">
      {(cards() ?? []).map((c) => (
        <Chip
          label={c.title}
          icon={importing() === c.name ? 'download' : c.kind === 'bundle' ? 'folder' : 'component'}
          selected={importing() === c.name}
          onPress={() => void use(c)}
          testID={`starter-market-${c.name}`}
        />
      ))}
    </View>
  );
}

/** 更多: the Marketplace panel, every package with its own search. */
const openMarket = () => reveal('market');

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
              chips={<MarketChips />}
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
