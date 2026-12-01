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
import { openSample, SAMPLE_NAME, startGuide } from './guide';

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
    title: '把网页做成宣传片',
    body: '贴一个网址，AI 照着它的配色、字体和文案做一支短片。',
    run: () => prefill.set('把这个网页做成一支 15 秒的宣传片：'),
  },
  {
    id: 'assets',
    icon: 'image',
    look: SECONDARY,
    title: '用我的素材做一支片子',
    body: '拖进几张图片、一段视频或音乐，AI 把它们排成一支片子。',
    run: () => {
      prefill.set('用这些素材做一支 15 秒的短片，配上音乐：');
      asking.set('图片、视频或音乐');
    },
  },
  {
    id: 'reference',
    icon: 'video',
    look: TERTIARY,
    title: '照着参考视频做',
    body: '拖进一支喜欢的片子，学它的节奏、转场和镜头运动。',
    run: () => {
      prefill.set('照着这支参考视频的节奏和转场，做一支同样感觉的片子：');
      asking.set('参考视频');
    },
  },
  {
    id: 'sample',
    icon: 'clapperboard',
    look: SECONDARY,
    title: '打开样例工程',
    body: 'MOGA 自己的宣传片，有图片、视频和音乐，随便改。',
    run: () => void openSample(),
    hidden: () => info()?.name === SAMPLE_NAME,
  },
  {
    id: 'tour',
    icon: 'mouse-pointer-click',
    look: PRIMARY,
    title: '跟着新手引导走一遍',
    body: '6 个小任务，指针先在真的界面上做一遍，再你来。',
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
      accessibilityLabel={`${s.title}：${s.body}`}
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
          <Text class="text-(length:--type-title-small) leading-(--type-title-small-line) font-medium text-foreground">第一步：接上一个模型</Text>
          <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">
            选一家模型服务，粘贴你的 API key。key 只存在这个浏览器里，请求从你的浏览器直接发给那家服务。
          </Text>
          <ProviderSettings />
          <View class="flex-row items-center gap-(--space-2) rounded-(--radius) bg-surface-container-high p-(--space-3)" testID="web-start-sample">
            <Text class="flex-1 text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">
              {info()?.name === SAMPLE_NAME ? '没有 key？先看看右边的样例工程，素材和时间线都能打开。' : '没有 key？先打开样例工程看看。'}
            </Text>
            <Button
              label={info()?.name === SAMPLE_NAME ? '播放样例' : '打开样例'}
              icon={info()?.name === SAMPLE_NAME ? 'play' : 'clapperboard'}
              variant="tonal"
              size="sm"
              onPress={() => (info()?.name === SAMPLE_NAME ? playing.set(true) : void openSample())}
              testID="web-start-sample-play"
            />
          </View>
        </View>
      </If>
      <View class="gap-(--space-2) rounded-(--radius-lg) bg-surface-container p-(--space-4)" testID="web-start-site">
        <Text class="text-(length:--type-title-small) leading-(--type-title-small-line) font-medium text-foreground">
          {ready() ? '把一个网页做成宣传片' : '第二步：挑一个网页'}
        </Text>
        <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">
          点一个试试，或者在下面的输入框里贴上你自己的网址。
        </Text>
        <View class="flex-row flex-wrap gap-(--space-2)">
          {SITES.map((x) => (
            <Chip
              label={x.label}
              icon="globe"
              onPress={() => prefill.set(`把这个网页做成一支 15 秒的宣传片：${x.url}`)}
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
      <Text class="px-(--space-1) text-(length:--type-label-medium) leading-(--type-label-medium-line) text-muted-foreground">从这里开始</Text>
      {STARTERS.filter((s) => !s.hidden?.()).map((s) => (
        <Card s={s} />
      ))}
    </View>
  );
}
