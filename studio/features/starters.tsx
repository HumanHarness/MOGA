// Ways to begin, on the chat panel while a conversation is empty (as NotebookLM lays out its starting points): each one
// either hands the composer the start of a message (the person finishes it: a link, their own files dropped or picked,
// which come into the project and go along as chips) or does the
// first step itself (opens the sample project, starts the tour). The work after that is an ordinary conversation, so
// the agent does it with the same operations as from the CLI or MCP.
import { Text, View } from 'nsh';
import { Button as Press } from 'nsh/base';
import { Icon, type IconName, type Tone } from '../ui/icon';
import { spot } from '../ui/spot';
import { Chip } from '../ui/chip';
import { asking, engines, info, playing, prefill } from '../store';
import { Button } from '../ui/button';
import { WEB } from '../api';
import { ProviderSettings } from './providers';
import { isSample, openSample, startGuide } from './guide';
import { t as tr } from 'nsh/i18n';

type Starter = {
  id: string;
  icon: IconName;
  /** The icon's round backdrop and its colour on it. */
  look: { bg: string; tone: Tone };
  title: string;
  body: string;
  run: () => void;
  /** Left out where it means nothing (the sample, inside the sample). */
  hidden?: () => boolean;
};

const PRIMARY = { bg: 'bg-primary-container', tone: 'on-primary-container' } as const;
const SECONDARY = { bg: 'bg-secondary-container', tone: 'on-secondary-container' } as const;
const TERTIARY = { bg: 'bg-tertiary-container', tone: 'on-tertiary-container' } as const;

export const STARTERS: Starter[] = [
  {
    id: 'site',
    icon: 'globe',
    look: PRIMARY,
    get title() {
      return tr('starter.site.title');
    },
    get body() {
      return tr('starter.site.body');
    },
    run: () => prefill.set(tr('starter.site.prefill')),
  },
  {
    id: 'assets',
    icon: 'image',
    look: SECONDARY,
    get title() {
      return tr('starter.assets.title');
    },
    get body() {
      return tr('starter.assets.body');
    },
    run: () => {
      prefill.set(tr('starter.assets.prefill'));
      asking.set(tr('starter.assets.asking'));
    },
  },
  {
    id: 'reference',
    icon: 'video',
    look: TERTIARY,
    get title() {
      return tr('starter.reference.title');
    },
    get body() {
      return tr('starter.reference.body');
    },
    run: () => {
      prefill.set(tr('starter.reference.prefill'));
      asking.set(tr('starter.reference.asking'));
    },
  },
  {
    id: 'sample',
    icon: 'clapperboard',
    look: SECONDARY,
    get title() {
      return tr('starter.sample.title');
    },
    get body() {
      return tr('starter.sample.body');
    },
    run: () => void openSample(),
    hidden: () => isSample(info()?.name),
  },
  {
    id: 'tour',
    icon: 'mouse-pointer-click',
    look: PRIMARY,
    get title() {
      return tr('starter.tour.title');
    },
    get body() {
      return tr('starter.tour.body');
    },
    run: () => startGuide(),
  },
];

function Card(props: { s: Starter }) {
  const s = props.s;
  return (
    <Press
      ref={spot(`starter-${s.id}`, () => s.run)}
      onPress={s.run}
      class="flex-row items-center gap-(--space-3) rounded-(--radius-lg) bg-surface-container p-(--space-3) hover:bg-surface-container-highest"
      accessibilityLabel={tr('comments.row', { kind: s.title, text: s.body })}
      testID={`starter-${s.id}`}
    >
      <View class={`h-10 w-10 items-center justify-center rounded-(--radius-full) ${s.look.bg}`}>
        <Icon name={s.icon} size={20} tone={s.look.tone} />
      </View>
      <View class="flex-1 gap-(--space-1)">
        <Text class="text-(length:--type-label-large) leading-(--type-label-large-line) font-medium text-foreground">{s.title}</Text>
        <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">{s.body}</Text>
      </View>
      <Icon name="chevron-right" size={16} tone="muted-foreground" />
    </Press>
  );
}

/** Sites to try the first one with, without finding a link of one's own. */
const SITES = [
  { label: 'Hacker News', url: 'https://news.ycombinator.com/' },
  { label: 'Shopify', url: 'https://www.shopify.com/' },
  { label: '虾皮 Shopee', url: 'https://shopee.tw/' },
];

/**
 * The web version's first steps, over the starters: a model service on the person's own key while none is set up
 * (the same panel as Settings > Agent), then a site to turn into a video, one of these or their own link.
 */
function WebStart() {
  const ready = () => engines().some((e) => e.ok);
  return (
    <View class="gap-(--space-3)" testID="web-start">
      <If when={!ready()}>
        <View class="gap-(--space-3) rounded-(--radius-lg) bg-surface-container p-(--space-4)" testID="web-start-model">
          <Text class="text-(length:--type-title-small) leading-(--type-title-small-line) font-medium text-foreground">{tr('web.step1')}</Text>
          <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">{tr('web.step1_body')}</Text>
          <ProviderSettings />
          <View class="flex-row items-center gap-(--space-2) rounded-(--radius) bg-surface-container-high p-(--space-3)" testID="web-start-sample">
            <Text class="flex-1 text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">
              {isSample(info()?.name) ? tr('web.no_key_sample') : tr('web.no_key')}
            </Text>
            <Button
              label={isSample(info()?.name) ? tr('web.play_sample') : tr('web.open_sample')}
              icon={isSample(info()?.name) ? 'play' : 'clapperboard'}
              variant="tonal"
              size="sm"
              onPress={() => (isSample(info()?.name) ? playing.set(true) : void openSample())}
              testID="web-start-sample-play"
            />
          </View>
        </View>
      </If>
      <View class="gap-(--space-2) rounded-(--radius-lg) bg-surface-container p-(--space-4)" testID="web-start-site">
        <Text class="text-(length:--type-title-small) leading-(--type-title-small-line) font-medium text-foreground">
          {ready() ? tr('starter.site.title') : tr('web.step2')}
        </Text>
        <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">{tr('web.step2_body')}</Text>
        <View class="flex-row flex-wrap gap-(--space-2)">
          {SITES.map((x) => (
            <Chip
              label={x.label}
              icon="globe"
              onPress={() => prefill.set(tr('starter.site.prefill') + x.url)}
              testID={`web-start-site-${x.label.split(' ')[0]}`}
            />
          ))}
        </View>
      </View>
    </View>
  );
}

/** The ways to begin, as cards under the empty conversation. */
export function Starters() {
  return (
    <View class="gap-(--space-2)" testID="starters">
      {WEB ? <WebStart /> : null}
      <Text class="px-(--space-1) text-(length:--type-label-medium) leading-(--type-label-medium-line) text-muted-foreground">{tr('starter.heading')}</Text>
      {STARTERS.filter((s) => !s.hidden?.()).map((s) => (
        <Card s={s} />
      ))}
    </View>
  );
}
