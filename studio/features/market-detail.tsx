// A Marketplace package on its own: a press on a card's cover or title opens it over the list, which stays where it
// was scrolled underneath, and 返回 goes back to it. It shows what the card shows, larger (the cover in the theme on
// screen, the title, who published it and its version, what a bundle or project holds), with what the card leaves
// out (its description, how often it was downloaded), the card's own button (导入, 更新, 打开工程) and right of it
// 分享, a round button that copies the package's page on trymoga.app. Everything comes from the search's own answer:
// nothing more is fetched.
import { Scroll, Text, View, type Signal } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { Button, IconButton } from '../ui/button';
import { Icon } from '../ui/icon';
import { radius } from '../ui/shape';
import { Avatar, contentsLine } from './account';
import { copyMarketLink } from './market-link';
import { CardAction, Cover, iconOf, type HubCard, type Online } from './online';

const SMALL = 'text-(length:--type-body-small) leading-(--type-body-small-line)';
const COVER_RADIUS = radius('radius-lg');

export function MarketDetail(props: { o: Online; open: Signal<HubCard | null> }) {
  // the list's newest answer for it (an import or update just made changes what it offers), else the card as pressed
  const c = () => props.o.found()?.find((x) => x.name === props.open()?.name) ?? props.open()!;
  const back = () => props.open.set(null);
  return (
    <View class="absolute inset-0 gap-(--space-2) bg-surface-container-low" testID="market-detail">
      <View class="flex-row items-center px-(--space-2)">
        <Button label={tr('market.back')} icon="arrow-left" variant="text" size="sm" onPress={back} testID="market-detail-back" />
      </View>
      <Scroll class="flex-1" contentClass="gap-(--space-3) px-(--space-4) pb-(--space-4)" testID="market-detail-body">
        <Cover c={c()} radius={COVER_RADIUS} />
        <View class="gap-(--space-2)">
          <View class="flex-row items-center gap-(--space-2)">
            <Icon name={iconOf(c())} size={20} tone="primary" />
            <Text class="flex-1 text-(length:--type-title-medium) leading-(--type-title-medium-line) font-medium text-foreground" testID="market-detail-title">
              {c().title}
            </Text>
          </View>
          <View class="flex-row items-center gap-(--space-2)">
            <Avatar user={c().publisher ?? { name: '?' }} size={24} />
            <Text class={`flex-1 truncate ${SMALL} text-muted-foreground`} testID="market-detail-publisher">
              {`${c().publisher?.name ?? c().name} · ${c().version}`}
            </Text>
          </View>
          {c().kind === 'bundle' || c().kind === 'project' ? (
            <Text class={`${SMALL} text-foreground`} testID="market-detail-contents">
              {contentsLine(c().contents)}
            </Text>
          ) : null}
          <Text class={`tabular-nums ${SMALL} text-muted-foreground`} testID="market-detail-downloads">
            {tr('market.downloads', { n: c().imports })}
          </Text>
        </View>
        <View class="flex-row flex-wrap items-center gap-(--space-2)">
          <CardAction o={props.o} c={c()} />
          {props.o.importing() === c().name ? null : (
            <IconButton icon="share-2" label={tr('market.share')} variant="tonal" size="sm" onPress={() => copyMarketLink(c())} testID="market-detail-share" />
          )}
        </View>
        {c().description ? (
          <Text class="text-(length:--type-body-medium) leading-(--type-body-medium-line) text-foreground" testID="market-detail-description">
            {c().description}
          </Text>
        ) : null}
      </Scroll>
    </View>
  );
}
