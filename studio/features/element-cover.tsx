// An element's picture in the palette: the frame of its composition it is drawn in (at the playhead when it is on screen
// now, else 40 % into its stretch), with its box outlined when it is on the frame the preview shows (the stage's drawn
// answer). Frames are asked for once per composition, time and theme and kept.
import { signal, token, View } from 'nsh';
import { op, outUrl } from '../api';
import { mode, composition as front, timeline } from '../store';
import { here, perScope, scoped } from '../scope';
import { Picture } from '../ui/surface';
import { Icon, type IconName, type Tone } from '../ui/icon';
import { PICTURE_RADIUS } from './library-tile';
import { drawn } from './preview-stage';
/** An element as the search finds it (palette-results.tsx El). */
type El = { composition: string; id: string; time?: string; at?: number };

const frames = scoped<Record<string, string>>({});
const boxes = scoped<Record<string, { x: number; y: number; w: number; h: number }>>({});
const asked = perScope(() => new Set<string>());

/** When to show it: the playhead's time for what is on screen, else 40 % into its stretch. */
export function timeOf(el: El): number {
  if (el.at !== undefined) return el.at;
  const m = /([\d.]+)\s*[–-]\s*([\d.]+)/.exec(el.time ?? '');
  return m ? +(+m[1]! + (+m[2]! - +m[1]!) * 0.4).toFixed(2) : 1;
}
export function elFrame(el: El): string {
  const w = here();
  const t = timeOf(el);
  const k = `${el.composition}@${t}:${mode()}`;
  const got = frames()[k];
  if (got !== undefined || asked().has(k)) return got ?? '';
  asked().add(k);
  const keep = (file?: string) => w.run(() => frames.set({ ...frames(), [k]: file ? outUrl(file) : '' }));
  void op<{ file: string }[]>('still', { composition: el.composition, theme: mode(), t: [t], cover: true })
    .then((x) => keep(x[0]?.file))
    .catch(() => keep());
  return '';
}
/** Its box on the frame shown, as a share of the frame (only for the composition in front, on screen now). */
export function elBox(el: El): { x: number; y: number; w: number; h: number } | null {
  if (el.at === undefined || el.composition !== front()) return null;
  const k = `${el.composition}#${el.id}@${el.at}`;
  const got = boxes()[k];
  if (got) return got;
  const w = here();
  if (!asked().has(k)) {
    asked().add(k);
    void drawn().then((all) =>
      w.run(() => {
        const tl = timeline();
        const d = all.find((x) => x.element === el.id);
        if (d && tl) boxes.set({ ...boxes(), [k]: { x: d.box.x / tl.width, y: d.box.y / tl.height, w: d.box.w / tl.width, h: d.box.h / tl.height } });
      }),
    );
  }
  return null;
}

export function ElementCover(props: { el: El; shown: boolean; icon: IconName; tone: Tone; big?: boolean }) {
  const src = () => (props.shown ? elFrame(props.el) : '');
  const b = () => (props.shown ? elBox(props.el) : null);
  const size = signal({ w: 0, h: 0 });
  return (
    <View
      class="items-center justify-center overflow-hidden bg-surface-container-lowest"
      style={{ aspectRatio: 16 / 9, borderRadius: PICTURE_RADIUS }}
      onLayout={(e) => size.set({ w: e.bounds.size.width, h: e.bounds.size.height })}
    >
      {src() ? <Picture src={src()} class="absolute inset-0 h-full w-full object-cover" /> : <Icon name={props.icon} size={24} tone={props.tone} />}
      {src() && b() ? (
        <View
          class="absolute rounded-(--radius-xs)"
          style={{
            borderWidth: 2,
            borderColor: token('primary'),
            left: b()!.x * size().w - 2,
            top: b()!.y * size().h - 2,
            width: b()!.w * size().w + 4,
            height: b()!.h * size().h + 4,
          }}
        />
      ) : null}
    </View>
  );
}
