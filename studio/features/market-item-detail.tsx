// One item of the Marketplace on its own, as its page on trymoga.app/market shows it: opened from its card (a press on
// its cover or title, in a list or in its package's 包含的内容), over what was there, and 返回 goes back to it. What it
// is, large and playing, before anything is imported: a video plays muted and looping from its file (a <video>: inline,
// muted so it may start by itself on iPad and in WebKit, the poster its cover until the first frame), with ▶/❚❚ and how
// far it is; a sound plays from its preview (one sound at a time: listen.ts) over its waveform, filled as far as it has
// played, with its length; a picture shows whole; anything else its cover. The Hub counts none of it a download
// (`?preview=1`). Then its kind and the package it comes from (pressed, that package's view), its title, who made and
// published it, what it is, its length, size and licence, and 导入, which brings in just this one (hub_import items).
// Leaving it, or the panel, stops what plays.
import { cleanup, signal, Text, Video, View, type Signal } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { Button as Press } from 'nsh/base';
import { Button, IconButton } from '../ui/button';
import { Chip } from '../ui/chip';
import { Picture } from '../ui/surface';
import { Icon } from '../ui/icon';
import { radius } from '../ui/shape';
import { LinearProgress } from '../ui/progress';
import { mode } from '../store';
import { Avatar } from './account';
import { copyMarketLink, itemLink } from './market-link';
import { creditLine, ItemAction, ItemChip, keyOf, lengthOf, previewable, Wave, wordsOf, type HubItem, type Items } from './market-items';
import { openMarketPreview } from './market-preview-open';
import { publisherName, type HubCard } from './online';
import { itemLook, kindIcon } from './package-kinds';
import { heard, held, sounding, stopSound, toggleSound } from './listen';

const SMALL = 'text-(length:--type-body-small) leading-(--type-body-small-line)';
const STAGE_RADIUS = radius('radius-lg');
const TIME = 'tabular-nums text-(length:--type-label-medium) leading-(--type-label-medium-line) text-muted-foreground';

/** The file as a preview asks for it: not counted as a download. */
export const previewUrl = (file: string) => `${file}${file.includes('?') ? '&' : '?'}preview=1`;

/** A video, playing muted and looping from the start, with ▶/❚❚ and how far it is. */
export function VideoStage(props: { i: HubItem }) {
  const i = props.i;
  const playing = signal(true);
  const at = signal({ t: 0, d: i.media?.duration ?? 0 });
  const poster = i.previews?.[mode()] ?? i.previews?.light;
  return (
    <View class="gap-(--space-2)">
      <View
        class="overflow-hidden bg-black"
        style={{ aspectRatio: i.media?.width && i.media.height ? i.media.width / i.media.height : 16 / 9, borderRadius: STAGE_RADIUS }}
      >
        <Video
          src={previewUrl(i.file!)}
          poster={poster}
          muted
          repeat
          paused={!playing()}
          onProgress={(e) => at.set({ t: e.currentTime, d: e.duration || at().d })}
          class="absolute inset-0 h-full w-full"
          testID="item-detail-video"
        />
      </View>
      <View class="flex-row items-center gap-(--space-2)">
        <IconButton
          icon={playing() ? 'pause' : 'play'}
          label={tr(playing() ? 'market.media.pause' : 'market.media.play', { title: i.title })}
          variant="tonal"
          size="sm"
          onPress={() => playing.set(!playing())}
          testID="item-detail-play"
        />
        <View class="flex-1">
          <LinearProgress value={() => (at().d > 0 ? Math.min(1, at().t / at().d) : 0)} testID="item-detail-progress" />
        </View>
        <Text class={TIME} testID="item-detail-time">{`${lengthOf(at().t)} / ${lengthOf(at().d)}`}</Text>
      </View>
    </View>
  );
}

/** A sound: ▶/❚❚, its waveform filled as far as it has played, where it is and its length. */
export function SoundStage(props: { i: HubItem }) {
  const i = props.i;
  const key = i.audio ?? '';
  const on = () => !!key && sounding() === key;
  const mine = () => !!key && held() === key;
  const played = () => (mine() && heard().d > 0 ? heard().t / heard().d : 0);
  const length = () => (mine() && heard().d > 0 ? heard().d : (i.media?.duration ?? 0));
  return (
    <View class="gap-(--space-2) bg-surface-container-lowest p-(--space-3)" style={{ borderRadius: STAGE_RADIUS }}>
      <Wave i={i} played={played} height={96} bars={72} testID="item-detail-wave" />
      <View class="flex-row items-center gap-(--space-2)">
        <IconButton
          icon={on() ? 'pause' : 'play'}
          label={tr(on() ? 'market.media.pause' : 'market.media.play', { title: i.title })}
          variant="filled"
          disabled={!key}
          onPress={() => key && toggleSound(key)}
          testID="item-detail-play"
        />
        <View class="flex-1" />
        <Text class={TIME} testID="item-detail-time">{`${lengthOf(mine() ? heard().t : 0)} / ${lengthOf(length())}`}</Text>
      </View>
    </View>
  );
}

/** A picture whole; anything else its cover (or its kind's mark). */
export function PictureStage(props: { i: HubItem }) {
  const i = props.i;
  const src = i.media?.type === 'image' && i.file && !/\.svg$/i.test(i.name) ? previewUrl(i.file) : (i.previews?.[mode()] ?? i.previews?.light ?? '');
  return (
    <View
      class="items-center justify-center overflow-hidden bg-surface-container-lowest"
      style={{ aspectRatio: i.media?.width && i.media.height ? i.media.width / i.media.height : 16 / 9, borderRadius: STAGE_RADIUS }}
      testID="item-detail-picture"
    >
      {src ? (
        <Picture src={src} placeholder={i.placeholders?.[mode()] ?? i.placeholders?.light} class="absolute inset-0 h-full w-full object-contain" />
      ) : (
        <Icon name={kindIcon(itemLook(i))} size={24} tone="muted-foreground" />
      )}
    </View>
  );
}

/** What a media file measures, as the site's facts say it: its length, its size and frame rate, its tempo and key. */
const factsOf = (i: HubItem) =>
  [
    i.media?.duration ? lengthOf(i.media.duration) : '',
    i.media?.width && i.media.height ? `${i.media.width}×${i.media.height}` : '',
    i.media?.fps ? `${i.media.fps} fps` : '',
    i.media?.bpm ? `${i.media.bpm} BPM` : '',
    i.media?.key ?? '',
    i.media?.credit?.license ?? i.package.license ?? '',
  ].filter(Boolean);

export function MarketItemDetail(props: { item: Signal<HubItem | null>; from?: Pick<Items, 'found'>; onPackage: (c: HubCard) => void }) {
  const i = () => props.item()!;
  const importing = signal('');
  // its own word on whether it is in (导入 here marks the list it was opened from too)
  const found = signal<HubItem[] | null>([props.item()!]);
  const shown = () => found()?.find((x) => keyOf(x) === keyOf(i())) ?? i();
  const look = () => itemLook(i());
  // leaving it (返回, another item, the panel) stops its sound; its video goes with the view
  cleanup(() => {
    if (sounding() && sounding() === i()?.audio) stopSound();
  });
  const back = () => {
    if (sounding() && sounding() === i().audio) stopSound();
    props.item.set(null);
  };
  return (
    <View class="absolute inset-0 gap-(--space-2) bg-surface-container-low" testID="item-detail">
      <View class="flex-row items-center px-(--space-2)">
        <Button label={tr('market.back')} icon="arrow-left" variant="text" size="sm" onPress={back} testID="item-detail-back" />
      </View>
      <View class="flex-1 gap-(--space-3) px-(--space-4) pb-(--space-4)">
        {look() === 'video' && i().file ? <VideoStage i={i()} /> : look() === 'music' || look() === 'sfx' ? <SoundStage i={i()} /> : <PictureStage i={i()} />}
        <View class="gap-(--space-2)">
          <View class="flex-row flex-wrap items-center gap-(--space-2)">
            <ItemChip i={i()} />
            <Press
              onPress={() => {
                // read before 返回 empties the view: after it there is no item to read its package from
                const pack = i().package;
                back();
                props.onPackage(pack);
              }}
              accessibilityLabel={tr('market.view_pack')}
              class="hover:opacity-80"
              testID="item-detail-package"
            >
              <Text class={`${SMALL} text-primary underline`}>{tr('market.part_of', { pack: i().package.title || i().package.name })}</Text>
            </Press>
          </View>
          <Text class="text-(length:--type-title-large) leading-(--type-title-large-line) font-medium text-foreground" testID="item-detail-title">
            {i().title}
          </Text>
          <View class="flex-row items-center gap-(--space-2)">
            <Avatar user={i().package.publisher ?? { name: '?' }} size={20} />
            <Text class={`flex-1 truncate ${SMALL} text-muted-foreground`}>{`${i().package.name} · ${publisherName(i().package)}`}</Text>
          </View>
          {[creditLine(i()), wordsOf(i())].filter(Boolean).length ? (
            <Text class="text-(length:--type-body-medium) leading-(--type-body-medium-line) text-foreground" testID="item-detail-description">
              {[creditLine(i()), wordsOf(i())].filter(Boolean).join(' · ')}
            </Text>
          ) : null}
          {factsOf(i()).length ? (
            <View class="flex-row flex-wrap gap-(--space-1)" testID="item-detail-facts">
              {factsOf(i()).map((f) => (
                <Chip label={f} size="sm" />
              ))}
            </View>
          ) : null}
        </View>
        <View class="flex-row flex-wrap items-center gap-(--space-2)">
          <ItemAction m={{ importing, found }} i={shown()} also={props.from} />
          {previewable(i()) ? (
            <Button
              label={tr('market.preview.open')}
              icon="eye"
              variant="tonal"
              size="sm"
              onPress={() => openMarketPreview(i())}
              testID="item-detail-preview"
            />
          ) : null}
          <IconButton
            icon="share-2"
            label={tr('market.share')}
            variant="tonal"
            size="sm"
            onPress={() => copyMarketLink(i(), itemLink(i()))}
            testID="item-detail-share"
          />
        </View>
      </View>
    </View>
  );
}
