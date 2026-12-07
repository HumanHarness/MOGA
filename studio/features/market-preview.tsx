// The market preview tab (素材预览): one tab at most in the preview's tab column, showing a MOGA Hub
// item large before it is imported. Pressing a Marketplace card's 预览 (or its own view's) opens it, or shows another
// item in the same tab, where it was. A video plays and a sound is heard (market-item-detail.tsx's stages); a picture
// shows whole; a component or a composition plays on a stage of its own, at its own size, with its default props, from
// market_preview (ops/market-preview.ts: the Hub's live preview of a component, a throwaway copy of a bundle's
// composition under the MOGA home's cache), at the top of the tab as a composition's frame is, under the preview's own
// play bar and gestures (market-player.tsx: drag or tap the frame and the room, two fingers sideways anywhere). Nothing of it is in the project, its
// history, its undo or its library: the tab shows no stage of the project, no selection, feedback, crop or comment.
// Its row says what it is and where it comes from, with 导入 (exactly that item, hub_import items) and ✕.
import { cleanup, effect, signal, Text, View } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { IconButton } from '../ui/button';
import { activeTab, closeTab, tabs } from '../store';
import { ItemAction, ItemChip, keyOf, type HubItem } from './market-items';
import { PictureStage, SoundStage, VideoStage } from './market-item-detail';
import { itemLook } from './package-kinds';
import { sounding, stopSound } from './listen';
import { MediaStage } from './preview-media';
import { Player } from './market-player';
import { ItemStage, staged } from './market-stage';

type BodyWheel = NonNullable<Parameters<typeof Player>[0]['bodyWheel']>;

/** The market preview tab in front, if it is. */
export const marketOn = () => activeTab()?.kind === 'market';
const shown = () => (marketOn() ? ((activeTab()!.market as HubItem | undefined) ?? null) : null);

/** The tab's content: what the item is and where it comes from, 导入 and ✕, then the item itself, large. */
export function MarketPreview() {
  const importing = signal('');
  const found = signal<HubItem[] | null>(null);
  // its own word on whether it is in, kept as the tab shows another item
  effect(() => {
    const i = shown();
    if (i && !found()?.some((x) => keyOf(x) === keyOf(i))) found.set([...(found() ?? []), i]);
  });
  const item = () => {
    const i = shown()!;
    return found()?.find((x) => keyOf(x) === keyOf(i)) ?? i;
  };
  const close = () => closeTab(tabs().findIndex((t) => t.kind === 'market'));
  // leaving the tab (another tab, closing it) stops what it plays
  cleanup(() => {
    if (sounding() && sounding() === shown()?.audio) stopSound();
  });
  const look = () => itemLook(shown()!);
  // two fingers sideways anywhere in the tab's body move what plays, as in the preview (the player hands its listener)
  let wheel: Parameters<BodyWheel>[0] | null = null;
  const bodyWheel: BodyWheel = (w) => (wheel = w);
  return (
    <View
      class="flex-1 gap-(--space-3) px-(--space-7) pb-(--space-3)"
      onWheel={(e: Parameters<Parameters<BodyWheel>[0]>[0]) => wheel?.(e)}
      testID="market-preview"
    >
      <View class="gap-(--space-1)">
        <View class="flex-row items-center gap-(--space-2)">
          <ItemChip i={shown()!} />
          <Text class="min-w-0 flex-1 truncate text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">
            {tr('market.from', { pack: shown()!.package.title || shown()!.package.name })}
          </Text>
          <ItemAction m={{ importing, found }} i={item()} />
          <IconButton icon="x" label={tr('market.preview.close')} size="sm" onPress={close} testID="market-preview-close" />
        </View>
        <Text class="truncate text-(length:--type-title-medium) leading-(--type-title-medium-line) font-medium text-foreground" testID="market-preview-title">
          {shown()!.title}
        </Text>
      </View>
      {/* drawn again for each item the tab shows */}
      {((i: HubItem) =>
        staged(i) ? (
          <ItemStage i={i} bodyWheel={bodyWheel} />
        ) : look() === 'video' && i.file ? (
          <VideoStage i={i} fill bodyWheel={bodyWheel} />
        ) : (
          // what has no time stands at the top too, as a composition's frame does
          <View class="flex-1 justify-start">{look() === 'music' || look() === 'sfx' ? <SoundStage i={i} /> : <PictureStage i={i} />}</View>
        ))(shown()!)}
    </View>
  );
}

/** Where the preview shows a still thing: the market preview tab's item, else a picture or a sound under media/. */
export function StillMedia(props: { path: string }) {
  return <>{marketOn() && shown() ? <MarketPreview /> : <MediaStage path={props.path} />}</>;
}
