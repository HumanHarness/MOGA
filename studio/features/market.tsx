// The Marketplace panel: MOGA Hub's packages, hottest first, with a search of its own; its rail switch opens it
// straight away, where the library's 在线 section is a scope switch away. A switch shows 素材 (components and bundles,
// imported into this project) or 工程 (whole projects, each opened as a new project of one's own, with a button that
// publishes this one, as the 工程 menu's item does). Browsing and
// importing need no account (signing in is for publishing), so it works signed out. Under the switch, the hot tags
// (market-tags.tsx), one of which narrows the list. A card's cover or title opens the
// package's detail view over the list (market-detail.tsx).
import { Scroll, signal, View } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { Button } from '../ui/button';
import { Chip, ChipGroup } from '../ui/chip';
import { TextField } from '../ui/field';
import { registerPanel } from '../panels';
import { onScope } from '../scope';
import { MarketDetail } from './market-detail';
import { HotTags } from './market-tags';
import { OnlineList, useOnline, type HubCard } from './online';
import { startPublishWhole } from './publish';

export function MarketPane() {
  const query = signal('');
  const projects = signal(false);
  /** the hot tag the list is narrowed to ('' none) */
  const tag = signal('');
  // the package whose detail view covers the list (which keeps its scroll underneath)
  const open = signal<HubCard | null>(null);
  const o = useOnline({ q: query, sort: 'hot', kind: () => (projects() ? 'project' : undefined), tag, open });
  return (
    <View class="flex-1 gap-(--space-2)" testID="market">
      <View class="gap-(--space-2) px-(--space-4)">
        <View class="flex-row items-center gap-(--space-2)">
          <ChipGroup testID="market-kind">
            <Chip
              label={tr('market.kind_assets')}
              icon="component"
              selected={!projects()}
              onPress={() => (projects.set(false), tag.set(''))}
              testID="market-kind-assets"
            />
            <Chip
              label={tr('market.kind_projects')}
              icon="clapperboard"
              selected={projects()}
              onPress={() => (projects.set(true), tag.set(''))}
              testID="market-kind-projects"
            />
          </ChipGroup>
          <View class="flex-1" />
          {projects() ? (
            <Button label={tr('market.publish_project')} icon="upload" variant="text" size="sm" onPress={startPublishWhole} testID="market-publish-project" />
          ) : null}
        </View>
        <HotTags kind={() => (projects() ? 'project' : undefined)} picked={tag} onPick={tag.set} testID="market-tags" />
        <TextField
          value={query()}
          onChange={query.set}
          onEscape={() => query.set('')}
          label={tr('market.search')}
          placeholder={tr(projects() ? 'market.search_projects_placeholder' : 'market.search_placeholder')}
          testID="market-search"
        />
      </View>
      <Scroll class="flex-1" contentClass="px-(--space-4) pb-(--space-4)" testID="market-list">
        <OnlineList o={o} />
      </Scroll>
      {open() ? <MarketDetail o={o} open={open} /> : null}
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
