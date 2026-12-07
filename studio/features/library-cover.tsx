// What a library item looks like as a picture, wherever it is shown (the library's cards and rows, the palette's):
// a picture's own file, a frame of a composition, an asset or a video, a project component drawn on its own, a token set's colours, a token's value, or else
// its kind's icon. Frames are asked for once per item and kept for every view that shows it.
import { Text, View } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { Picture } from '../ui/surface';
import { Icon } from '../ui/icon';
import { Chip } from '../ui/chip';
import { base, op, fileUrl, outUrl, WEB } from '../api';
import { mode } from '../store';
import { later } from '../background';
import { here, perScope, scoped } from '../scope';
import { iconOf, inkOf, keyOf, type Row } from './assets-library';
import { PICTURE_RADIUS } from './library-tile';

/** Frames asked for once per row and kept: its URL, '' when it has none. */
const frames = scoped<Record<string, string>>({});
const asked = perScope(() => new Set<string>());
/** A row's picture: its own file, or a frame of it (asked for the first time this is read, '' until it is in). */
export function frameOf(r: Row): string {
  const w = here();
  if (r.kind === 'media' && r.media === 'image') return fileUrl(r.name);
  // a frame part way in, where something is usually on screen
  const t = r.duration ? +(r.duration * 0.4).toFixed(2) : 1;
  // the web version runs no ffmpeg (reference_frame): the tab decodes the video's still itself (web/src/serve.ts /footage)
  if (r.kind === 'reference' && WEB && !r.project) return `${base()}/footage?${new URLSearchParams({ src: r.name, fps: '30', n: String(Math.round(t * 30)) })}`;
  // a composition or asset in the Studio's own light or dark, as the preview shows it
  const theme = r.kind === 'reference' ? undefined : mode();
  const k = theme ? `${keyOf(r)}:${theme}` : keyOf(r);
  const got = frames()[k];
  if (got !== undefined || r.project || asked().has(k)) return got ?? '';
  if (r.kind !== 'composition' && r.kind !== 'asset' && r.kind !== 'reference' && r.kind !== 'component') return '';
  asked().add(k);
  // rendered frames live under out/, which the server hands out as /files/
  const keep = (file?: string) => w.run(() => frames.set({ ...frames(), [k]: file ? outUrl(file) : '' }));
  const ask = () =>
    (r.kind === 'reference'
      ? op<{ file: string }>('reference_frame', { reference: r.name, t })
      : r.kind === 'component'
        ? // a component on its own, as its x-moga-preview shows it, cut to what it draws: the middle of three
          // frames, where an entrance has landed and an exit has not begun
          op<{ frames: { file: string }[] }>('preview_component', { tag: r.name, theme, frames: 3, trim: true }).then((x) => x.frames[1] ?? x.frames[0])
        : op<{ file: string }[]>('still', { [r.kind]: r.name, theme, t: [t], cover: true }).then((x) => x[0])
    )
      .then((f) => keep(f?.file))
      .catch(() => keep());
  // one at a time and only while the Studio is quiet: each frame is a whole stage loaded in the same page, and drawing
  // them while the film played took its first seconds on an iPad from 24 to 10 frames a second
  later({ run: ask });
  return '';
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
      ) : frameOf(r) || r.placeholder ? (
        // a video's frame still being made: its blurred placeholder stands in meanwhile
        <Picture src={frameOf(r)} placeholder={r.placeholder} class="absolute inset-0 h-full w-full object-cover" testID={`cover-${r.kind}-${r.name}`} />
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
