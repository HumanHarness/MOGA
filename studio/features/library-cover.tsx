// What a library item looks like as a picture, wherever it is shown (the library's cards and rows, the palette's):
// a picture's own file, a frame of a composition, an asset or a video, a project component drawn on its own, a token set's colours, a token's value, or else
// its kind's icon. Frames are asked for once per item and kept for every view that shows it. An asset that draws less
// than the frame (a button, a label) is cut to what it draws and shown enlarged, as an element is (element-cover.tsx).
import { cleanup, Image, signal, Text, untracked, View, type Signal } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { Picture } from '../ui/surface';
import { Icon } from '../ui/icon';
import { Chip } from '../ui/chip';
import { base, rpc, fileUrl, viewable, WEB, type Region } from '../api';
import { outPath } from '../file-url';
import { note } from '../log';
import { mode } from '../store';
import { later, rushWhile } from '../background';
import { here, perScope } from '../scope';
import { iconOf, inkOf, keyOf, type Row } from './assets-library';
import { mediaColour } from './media-colour';
import { PICTURE_RADIUS } from './library-tile';

/** What an asset draws on its frame, when that is less than the frame: its box and the frame's size. */
type Cut = { box: Region; w: number; h: number };
type CoverFrame = { url: string; cut?: Cut };
/** Replacing a mounted Image restarts its fade. Notify just the cards waiting for this picture. */
const frames = perScope(() => new Map<string, Signal<CoverFrame | undefined>>());
/** An asset is cut to what it draws only when that leaves out at least this share of the frame's area. */
const CUT_BELOW = 0.6;

/** The box around every element of an asset drawn at a moment, or none when they fill most of the frame. */
export function cutOfAsset(boxes: Region[], frame: { w: number; h: number }): Region | null {
  if (!boxes.length) return null;
  const x = Math.max(0, Math.min(...boxes.map((b) => b.x)));
  const y = Math.max(0, Math.min(...boxes.map((b) => b.y)));
  const box = {
    x,
    y,
    w: Math.min(frame.w, Math.max(...boxes.map((b) => b.x + b.w))) - x,
    h: Math.min(frame.h, Math.max(...boxes.map((b) => b.y + b.h))) - y,
  };
  return box.w > 0 && box.h > 0 && box.w * box.h < CUT_BELOW * frame.w * frame.h ? box : null;
}

/** The share of the picture box what is cut fills at most, so what is around it shows. */
const FILL = 0.8;
/** Where the frame sits in a `box` sized picture box so `el` is fitted and centred: never larger than the still's own
 * pixels (so it stays sharp), never smaller than the whole frame fitted (something as big as the frame shows the frame). */
export function fitOf(el: Region, frame: { w: number; h: number }, box: { w: number; h: number }) {
  const k = Math.min((box.w * FILL) / Math.max(1, el.w), (box.h * FILL) / Math.max(1, el.h), 1);
  const s = Math.max(k, Math.min(box.w / frame.w, box.h / frame.h));
  return {
    position: 'absolute' as const,
    width: frame.w * s,
    height: frame.h * s,
    left: (box.w - el.w * s) / 2 - el.x * s,
    top: (box.h - el.h * s) / 2 - el.y * s,
  };
}

/** A frame filling its picture box with `box` (a part of it) fitted and centred. */
export function CutPicture(props: { url: string; box: Region; frame: { w: number; h: number }; testID?: string }) {
  const size = signal<{ w: number; h: number } | null>(null);
  return (
    <View class="absolute inset-0" onLayout={(e) => size.set({ w: e.bounds.size.width, h: e.bounds.size.height })}>
      {size() ? <Image src={viewable(props.url)} style={fitOf(props.box, props.frame, size()!)} testID={props.testID} /> : null}
    </View>
  );
}

// ---- what a person is looking at now goes first
/** The pictures on screen in the palette, by the key their frame is kept under (several cards may show one): they go
 * ahead of every other piece of background work, and start without waiting for the Studio to be quiet. */
const soon = perScope(() => new Map<string, number>());
export const SOON = 9000;
/** Whether a frame kept under `k` is wanted on screen now. */
export const isSoon = (k: string) => (soon().get(k) ?? 0) > 0;
/** Marks the frame kept under `k` as on screen until the returned function is called. */
export function wantSoon(k: string): () => void {
  const m = soon();
  m.set(k, (m.get(k) ?? 0) + 1);
  return () => {
    const n = (m.get(k) ?? 1) - 1;
    if (n > 0) m.set(k, n);
    else m.delete(k);
  };
}
/** A picture wanted on screen whose frame is not in yet: background work starts at once. */
const pending = perScope(() => new Set<string>());
rushWhile(() => [...pending()].some((k) => isSoon(k)));
/** Asks for a frame kept under `k` when the Studio is quiet, or first and at once while it is wanted on screen. */
export function ask(k: string, run: () => Promise<unknown>) {
  const w = here();
  const p = pending();
  p.add(k);
  later({
    priority: () => (!w.closed && w.run(() => isSoon(k)) ? SOON : 0),
    run: () => run().finally(() => p.delete(k)),
  });
}

/** Marks `r`'s frame as on screen while this is mounted (a card shown outside a list: a tab's, the Exports panel's), so
 * it is drawn first and at once rather than when the Studio is next quiet. */
export function Wanted(props: { r: Row | null }) {
  const r = props.r;
  if (r) cleanup(wantSoon(untracked(() => frameKey(r))));
  return null;
}

/** The key a row's frame is kept under: its picture in the Studio's own light or dark, as the preview shows it. */
export const frameKey = (r: Row) =>
  JSON.stringify([
    base(),
    keyOf(r),
    r.kind === 'reference' ? null : mode(),
    !r.project && (r.kind === 'reference' || r.kind === 'media') ? mediaColour(r.name)?.id : null,
  ]);

/** A row's picture: its own file, or a frame of it (asked for the first time this is read, '' until it is in). */
export function frameOf(r: Row): string {
  return coverFrame(r)?.url ?? '';
}

export function pictureUrl(name: string) {
  return frameOf({ kind: 'media', media: 'image', name, title: name, folder: '', tags: [], detail: '' });
}

function coverFrame(r: Row): CoverFrame | undefined {
  if (r.inline) return;
  const w = here();
  const picture = r.kind === 'media' && r.media === 'image';
  const interpreted = !r.project && (picture || r.kind === 'reference') && mediaColour(r.name);
  if (picture && !interpreted) return { url: fileUrl(r.name) };
  // a frame part way in, where something is usually on screen
  const t = r.duration ? +(r.duration * 0.4).toFixed(2) : 1;
  // the web version runs no ffmpeg (reference_frame): the tab decodes the video's still itself (web/src/serve.ts /footage)
  if (r.kind === 'reference' && WEB && !r.project && !interpreted)
    return { url: `${base()}/footage?${new URLSearchParams({ src: r.name, fps: '30', n: String(Math.round(t * 30)) })}` };
  // a composition or asset in the Studio's own light or dark, as the preview shows it
  const theme = r.kind === 'reference' ? undefined : mode();
  const k = frameKey(r);
  if (r.project || (!picture && r.kind !== 'composition' && r.kind !== 'asset' && r.kind !== 'reference' && r.kind !== 'component')) return;
  const cache = frames();
  const got = cache.get(k);
  if (got) return got();
  const frame = signal<CoverFrame | undefined>(undefined);
  cache.set(k, frame);
  const at = base();
  let cut: Cut | undefined;
  const run = () =>
    (picture
      ? rpc('reference_frame', { picture: r.name }, w)
      : r.kind === 'reference'
        ? rpc('reference_frame', { reference: r.name, t }, w)
        : r.kind === 'component'
          ? // perf: background (ask queues one card at a time, three frames share one crop)
            rpc('still', { component: r.name, theme, t: [0, (r.duration ?? 2) / 2, r.duration ?? 2], cover: true, width: 640 }, w).then((x) => x[1] ?? x[0])
          : r.kind === 'asset'
            ? // what it draws then, to cut it out when it is small on its frame
              Promise.all([
                // perf: background (ask: the queue, one at a time while the Studio is quiet)
                rpc('still', { asset: r.name, theme, t: [t], cover: true }, w),
                rpc('elements_at', { asset: r.name, t }, w).catch(() => ({ elements: [] })),
                rpc('timeline', { asset: r.name }, w).catch(() => null),
              ]).then(([x, at, tl]) => {
                const frame = tl ? { w: tl.width, h: tl.height } : null;
                const box =
                  frame &&
                  cutOfAsset(
                    at.elements.map((e) => e.box),
                    frame,
                  );
                if (box && frame) cut = { box, ...frame };
                return x[0];
              })
            : // perf: background (ask: the queue, one at a time while the Studio is quiet)
              rpc(
                'still',
                {
                  composition: r.name,
                  theme,
                  t: [t],
                  cover: true,
                  // a card's picture, shrunk where it is kept (an asset stays whole: it may be cut and enlarged)
                  width: 640,
                },
                w,
              ).then((x) => x[0])
    )
      .then((f) => {
        if (f?.file) frame.set({ url: `${at}/${outPath(f.file)}`, cut });
      })
      // the card keeps its kind's icon; the log says why
      .catch((e) => note('warn', 'studio.cover', { msg: (e as Error).message, data: { kind: r.kind, name: r.name } }));
  // one at a time and only while the Studio is quiet: each frame is a whole stage loaded in the same page, and drawing
  // them while the film played took its first seconds on an iPad from 24 to 10 frames a second. One on screen in the
  // palette goes first (ask)
  ask(k, async () => {
    if (w.closed || base.of(w)() !== at) {
      cache.delete(k);
      return;
    }
    await w.run(run);
  });
  return frame();
}

/** A token set's picture: its colours side by side, filling the card's picture. */
export function SwatchStrip(props: { colors: string[] }) {
  return (
    <View class="absolute inset-0 flex-row" testID="swatch-strip">
      {props.colors.map((c) => (
        <View class="h-full flex-1" style={{ backgroundColor: c }} />
      ))}
    </View>
  );
}

/** What fills a row's picture box: its colours, its value (a token), its picture or frame, or its kind's icon. */
export function CoverContent(props: { r: Row }) {
  const r = props.r;
  const picture = () => coverFrame(r);
  // read in the markup, so the frame shows once it is in
  if (r.missing) return <MissingCover />;
  // a file in the cloud: no frame is asked for (that would download it); its kind's icon and where it is
  if (r.cloud) return <CloudCover r={r} />;
  return (
    <>
      {r.swatches?.length ? (
        <SwatchStrip colors={r.swatches} />
      ) : r.kind === 'token' ? (
        <Text
          class="tabular-nums truncate px-(--space-3) text-(length:--type-title-medium) leading-(--type-title-medium-line) text-foreground"
          style={r.type === 'fontFamily' ? { fontFamily: r.value } : undefined}
        >
          {r.type === 'fontFamily' ? 'Aa' : (r.value ?? '')}
        </Text>
      ) : picture()?.cut ? (
        // an asset smaller than its frame: what it draws, enlarged
        <CutPicture url={picture()!.url} box={picture()!.cut!.box} frame={picture()!.cut!} testID={`cover-${r.kind}-${r.name}`} />
      ) : picture()?.url || r.placeholder ? (
        // a video's frame still being made: its blurred placeholder stands in meanwhile
        <Picture
          src={picture()?.url ?? ''}
          placeholder={r.placeholder}
          class="absolute inset-0 h-full w-full object-cover"
          testID={`cover-${r.kind}-${r.name}`}
        />
      ) : (
        <Icon name={iconOf(r)} size={24} tone={inkOf(r)} />
      )}
    </>
  );
}

/** A file that is not there: the error container, a broken link and 文件丢失. */
function MissingCover() {
  return (
    <View class="absolute inset-0 items-center justify-center gap-(--space-1) bg-bad/40" testID="missing-cover">
      <Icon name="unlink" size={24} tone="bad-foreground" />
      <Text class="text-(length:--type-label-medium) leading-(--type-label-medium-line) font-medium text-bad-foreground">{tr('missing.badge')}</Text>
    </View>
  );
}

/** A file kept in the cloud (the web version): its kind's icon, and 在云端 as a chip in the corner, clear of the play
 * button. */
function CloudCover(props: { r: Row }) {
  return (
    <View class="absolute inset-0 items-center justify-center bg-muted" testID={`cloud-cover-${props.r.name}`}>
      <Icon name={iconOf(props.r)} size={24} tone={inkOf(props.r)} />
      <View class="absolute left-(--space-2) top-(--space-2)">
        <Chip label={tr('library.in_cloud')} icon="cloud-download" size="sm" />
      </View>
    </View>
  );
}

/** A card's 16:9 picture box, not pressed itself: its content once `shown` (a card scrolled out of sight asks for no
 * frame), else its kind's icon. */
export function Cover(props: { r: Row; shown: boolean; testID?: string }) {
  return (
    <View
      class="items-center justify-center overflow-hidden bg-surface-container-lowest"
      style={{ aspectRatio: 16 / 9, borderRadius: PICTURE_RADIUS }}
      testID={props.testID}
    >
      {props.shown ? <CoverContent r={props.r} /> : <Icon name={iconOf(props.r)} size={24} tone={inkOf(props.r)} />}
    </View>
  );
}

/** A row's small picture at its end (the palette's list): the same picture as its card, 56 × 40. */
export function Thumb(props: { r: Row; shown: boolean; testID?: string }) {
  return (
    <View class="h-10 w-14 items-center justify-center overflow-hidden rounded-(--radius-sm) bg-surface-container-lowest" testID={props.testID}>
      {props.shown ? <CoverContent r={props.r} /> : <Icon name={iconOf(props.r)} size={16} tone={inkOf(props.r)} />}
    </View>
  );
}
