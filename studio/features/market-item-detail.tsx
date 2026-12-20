// One item of the Marketplace on its own, as its page on trymoga.app/market shows it: opened from its card (a press on
// its cover or title, in a list or in its package's 包含的内容), over what was there, under a head of ‹ and its name
// (‹ goes back to it). What it is, large and playing, before anything is imported: a component or a composition on a stage of its own
// (market-stage.tsx), so it plays on the Home too, where no project's preview tab is; a video plays muted and looping from its file (a <video>: inline,
// muted so it may start by itself on iPad and in WebKit, the poster its cover until the first frame), under the
// preview's own play bar, held and dragged or swiped sideways to move through it (market-player.tsx); a sound plays from its preview (one sound at a time: listen.ts) over its waveform, filled as far as it has
// played, with its length; a picture shows whole; anything else its cover. The Hub counts none of it a download
// (`?preview=1`). Then its kind and the package it comes from (pressed, that package's view), its title, who made and
// published it, what it is, its length, size and licence, and 导入, which brings in just this one (hub_import items).
// Leaving it, or the panel, stops what plays.
import { cleanup, Scroll, signal, Text, Video, View } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { Button as Press } from 'nsh/base';
import { Button, IconButton } from '../ui/button';
import { Chip } from '../ui/chip';
import { Picture } from '../ui/surface';
import { Icon } from '../ui/icon';
import { radius } from '../ui/shape';
import { scrubCursor } from '../ui/cursors';
import { launching, mode } from '../store';
import { Avatar } from './account';
import { copyMarketLink, itemLink } from './market-link';
import { creditLine, ItemAction, ItemChip, keyOf, lengthOf, previewable, Wave, wordsOf, type HubItem, type Items } from './market-items';
import { openMarketPreview } from './market-preview-open';
import { MediaBar, ownTime, Player, scrubbing } from './market-player';
import { ItemStage, staged } from './market-stage';
import { publisherName, type HubCard } from './online';
import { itemLook, kindIcon } from './package-kinds';
import { heard, held, sounding, stopSound, toggleSound } from './listen';

const SMALL = 'text-(length:--type-body-small) leading-(--type-body-small-line)';
const STAGE_RADIUS = radius('radius-lg');
/** How often a playing clip moves the bar (ms): smooth enough for the handle to glide. */
const PROGRESS_MS = 50;
const TIME = 'tabular-nums text-(length:--type-label-medium) leading-(--type-label-medium-line) text-muted-foreground';

/** The file as a preview asks for it: not counted as a download. */
export const previewUrl = (file: string) => `${file}${file.includes('?') ? '&' : '?'}preview=1`;

/** A video, playing muted and looping from the start, under the preview's play bar and gestures (market-player.tsx):
 * held and dragged sideways it scrubs, a tap plays or pauses, a sideways swipe moves through it. `fill`: in the
 * preview's 素材预览 tab, the largest frame that fits, at the top of the room; else the panel's width. */
export function VideoStage(props: { i: HubItem; fill?: boolean; bodyWheel?: Parameters<typeof Player>[0]['bodyWheel'] }) {
  const i = props.i;
  let video: { seek: (s: number) => void } | null = null;
  const own = ownTime({ length: i.media?.duration ?? 0, fps: i.media?.fps, onSeek: (t) => video?.seek(t) });
  const poster = i.previews?.[mode()] ?? i.previews?.light;
  const aspect = i.media?.width && i.media.height ? i.media.width / i.media.height : 16 / 9;
  const clip = (
    <Video
      ref={(r: unknown) => (video = r as typeof video)}
      src={previewUrl(i.file!)}
      poster={poster}
      muted
      repeat
      paused={!own.playing()}
      progressUpdateInterval={PROGRESS_MS}
      onProgress={(e) => {
        // what it plays moves the bar; a person's drag moves the clip instead (onSeek)
        if (own.playing()) own.at.set(e.currentTime);
        if (e.duration) own.length.set(e.duration);
      }}
      class="absolute inset-0 h-full w-full"
      testID="item-detail-video"
    />
  );
  if (props.fill)
    return (
      <Player time={own.time} aspect={aspect} title={i.title} bodyWheel={props.bodyWheel} testID="market-preview">
        {clip}
      </Player>
    );
  const width = signal(0);
  const g = scrubbing(own.time, () => width());
  return (
    <View class="gap-(--space-2)">
      <View
        class="overflow-hidden bg-black"
        style={{ aspectRatio: aspect, borderRadius: STAGE_RADIUS, cursor: scrubCursor(g.held()) }}
        onLayout={(e) => width.set(e.bounds.size.width)}
        {...g.drag}
        testID="item-detail-frame"
      >
        {clip}
        {/* over the clip, so its presses and wheel come here rather than to the player; in a page that scrolls, only a
            sideways swipe scrubs */}
        <View class="absolute inset-0" onWheel={g.aroundWheel} />
      </View>
      <MediaBar time={own.time} title={i.title} testID="item-detail" />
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

/** A detail view's head: ‹ back to the list, and the name of what it shows. `page`: the Home's, the size and place of
 * its views' titles, over the page's own; in the rail's panel, a panel's head. */
export function DetailHead(props: { title: string; page?: boolean; onBack: () => void; testID: string }) {
  return (
    <View
      class={`shrink-0 flex-row items-center gap-(--space-1) ${props.page ? 'min-h-14 pl-(--space-5) pr-(--space-7) pt-(--space-5) pb-(--space-3)' : 'h-(--panel-header) px-(--space-2)'}`}
      testID={`${props.testID}-head`}
    >
      <IconButton icon="chevron-left" label={tr('market.back')} onPress={props.onBack} testID={`${props.testID}-back`} />
      <Text
        class={`min-w-0 flex-1 truncate text-foreground ${props.page ? 'text-(length:--type-title-large) leading-(--type-title-large-line)' : 'text-(length:--type-title-medium) leading-(--type-title-medium-line) font-medium'}`}
        testID={`${props.testID}-title`}
      >
        {props.title}
      </Text>
    </View>
  );
}

/** The ground a detail view covers the list with: the page's own on the Home, the panel's in the rail. */
export const detailGround = (page?: boolean) => (page ? 'bg-surface-container-lowest' : 'bg-surface-container-low');

export function MarketItemDetail(props: {
  item: HubItem;
  register: (retire: () => void) => void;
  onClose: () => void;
  from?: Pick<Items, 'found'>;
  onPackage: (c: HubCard) => void;
  onBack: () => void;
  page?: boolean;
}) {
  const i = () => props.item;
  const importing = signal('');
  // its own word on whether it is in (导入 here marks the list it was opened from too)
  const found = signal<HubItem[] | null>([props.item]);
  const shown = () => found()?.find((x) => keyOf(x) === keyOf(i())) ?? i();
  const look = () => itemLook(i());
  // leaving it (返回, another item, the panel) stops its sound; its video goes with the view
  cleanup(() => {
    if (sounding() && sounding() === i()?.audio) stopSound();
  });
  const closing = signal(false);
  let drawing = false;
  let timeout: ReturnType<typeof setTimeout> | undefined;
  cleanup(() => clearTimeout(timeout));
  const onDraw = (busy: boolean) => {
    drawing = busy;
    if (!busy && closing()) props.onClose();
  };
  // Detaching a sandboxed WebGPU frame mid-draw can stall the whole page.
  const retire = () => {
    if (sounding() && sounding() === i().audio) stopSound();
    if (!drawing) return props.onClose();
    closing.set(true);
    timeout = setTimeout(props.onClose, 30_000);
  };
  props.register(retire);
  return (
    <View class={closing() ? 'hidden' : `absolute inset-0 gap-(--space-2) ${detailGround(props.page)}`} testID="item-detail">
      <DetailHead title={i().title} page={props.page} onBack={props.onBack} testID="item-detail" />
      <Scroll class="flex-1" contentClass="w-full max-w-4xl self-center gap-(--space-3) px-(--space-4) pb-(--space-4)" testID="item-detail-body">
        {staged(i()) ? (
          <ItemStage i={i()} inline closing={closing} onDraw={onDraw} />
        ) : look() === 'video' && i().file ? (
          <VideoStage i={i()} />
        ) : look() === 'music' || look() === 'sfx' ? (
          <SoundStage i={i()} />
        ) : (
          <PictureStage i={i()} />
        )}
        <View class="gap-(--space-2)">
          <View class="flex-row flex-wrap items-center gap-(--space-2)">
            <ItemChip i={i()} />
            <Press
              onPress={() => {
                props.onPackage(i().package);
              }}
              accessibilityLabel={tr('market.view_pack')}
              class="hover:opacity-80"
              testID="item-detail-package"
            >
              <Text class={`${SMALL} text-primary underline`}>{tr('market.part_of', { pack: i().package.title || i().package.name })}</Text>
            </Press>
          </View>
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
          {/* here it already plays; the preview's tab shows it larger beside a project (none on the Home) */}
          {previewable(i()) && !launching() ? (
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
      </Scroll>
    </View>
  );
}
