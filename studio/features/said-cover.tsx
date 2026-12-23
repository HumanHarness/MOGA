// What a moment found by what is said in it looks like as a picture (palette-said.ts): the frame on screen while it is
// said. A transcribed video's line shows that video's frame, a caption the frame of its composition then, in the Studio's
// light or dark as the preview shows it; a sound's line and a subtitle file's line have no frame and keep the card's icon.
// A frame is asked for once per moment and kept, through the same queue as the library's pictures (one at a time while
// the Studio is quiet, the one on screen in the palette first).
import { signal, View, type JSX, type Signal } from 'nsh';
import type { SaidMoment } from '../../core/element-search.ts';
import { base, rpc, WEB } from '../api';
import { outPath } from '../file-url';
import { mode } from '../store';
import { here, perScope } from '../scope';
import { ask } from './library-cover';
import { PICTURE_RADIUS } from './library-tile';
import { Picture } from '../ui/surface';

/** A video file, whose frames a moment of its transcript can show. */
const VIDEO = /\.(mp4|mov|webm|m4v|mkv|mxf)$/i;
/** How far into the line the frame is taken: at its very start the cut before it may still be on screen. */
const LAND_S = 0.5;

/** The second a moment is shown at: half a second into its line, or its middle when the line is shorter. */
export const sayingAt = (m: SaidMoment) => +Math.min(m.start + LAND_S, (m.start + m.end) / 2).toFixed(3);

/** Whether a moment has a frame to show: a caption's composition, or a transcribed video. */
export const framed = (m: SaidMoment) => m.from === 'caption' || (m.from === 'transcript' && VIDEO.test(m.file));

/** The key a moment's picture is kept under (wantSoon takes it); null for one with no frame. */
export const saidFrameKey = (m: SaidMoment) =>
  framed(m) ? JSON.stringify(['said', base(), m.from, m.file, sayingAt(m), m.from === 'caption' ? mode() : null]) : null;
const shots = perScope(() => new Map<string, Signal<string | null | undefined>>());

/** A moment's frame (asked for the first time this is read): its address, undefined until it is in, null when it has
 * none. */
export function saidShot(m: SaidMoment): string | null | undefined {
  const k = saidFrameKey(m);
  if (!k) return null;
  const cache = shots();
  const got = cache.get(k);
  if (got) return got();
  const shot = signal<string | null | undefined>(undefined);
  cache.set(k, shot);
  const t = sayingAt(m);
  const project = base();
  // the web version runs no ffmpeg (reference_frame): the tab decodes the video's still itself (web/src/serve.ts /footage)
  if (m.from === 'transcript' && WEB) {
    shot.set(`${project}/footage?${new URLSearchParams({ src: m.file, fps: '30', n: String(Math.round(t * 30)) })}`);
    return shot();
  }
  const w = here();
  const theme = mode();
  ask(k, async () => {
    if (w.closed || base.of(w)() !== project) {
      cache.delete(k);
      return;
    }
    try {
      const file =
        m.from === 'caption'
          ? // perf: background (ask: the queue, one at a time while the Studio is quiet)
            (await rpc('still', { composition: m.file, theme, t: [t], cover: true, width: 640 }, w))[0]?.file
          : (await rpc('reference_frame', { reference: m.file, t }, w)).file;
      shot.set(file ? `${project}/${outPath(file)}` : null);
    } catch {
      // the card keeps its icon: a video gone or a composition that does not compile has no frame to show
      shot.set(null);
    }
  });
  return shot();
}

/** The moment's frame filling its box once `shown`, else `fallback`. */
function SaidPicture(props: { moment: SaidMoment; shown: boolean; fallback: JSX.Element; testID?: string }) {
  const url = () => (props.shown ? saidShot(props.moment) : undefined);
  return (
    <View class="absolute inset-0 items-center justify-center">
      {url() ? <Picture src={url()!} class="absolute inset-0 h-full w-full object-cover" testID={props.testID} /> : props.fallback}
    </View>
  );
}

/** A card's 16:9 picture box for a moment (the palette's grid). */
export function SaidCover(props: { moment: SaidMoment; shown: boolean; fallback: JSX.Element; testID?: string }) {
  return (
    <View class="items-center justify-center overflow-hidden bg-surface-container-lowest" style={{ aspectRatio: 16 / 9, borderRadius: PICTURE_RADIUS }}>
      <SaidPicture {...props} />
    </View>
  );
}

/** A moment's small picture at the end of its row (the palette's list), 56 × 40 as a library row's. */
export function SaidThumb(props: { moment: SaidMoment; shown: boolean; fallback: JSX.Element; testID?: string }) {
  return (
    <View class="h-10 w-14 items-center justify-center overflow-hidden rounded-(--radius-sm) bg-surface-container-lowest">
      <SaidPicture {...props} />
    </View>
  );
}
