// A slow push on a still (or a held clip) so a picture is never dead on screen: it fills the frame and drifts toward
// what matters while it grows a little, on one gentle ease from start to end.
import type { Recipe } from '../ops/recipes.ts';

const TOWARD: Record<string, [number, number]> = { center: [0, 0], left: [-1, 0], right: [1, 0], top: [0, -1], bottom: [0, 1] };

export default {
  mode: 'edit',
  description:
    'A Ken Burns move: a picture or clip fills the frame and slowly pushes in (zoom) toward a side over the whole shot, so a still is never static. Put it on the track under titles.',
  params: {
    src: { type: 'string', description: 'A picture or clip (media id or file)' },
    dur: { type: 'number', default: 5 },
    zoom: { type: 'number', default: 1.12, description: 'How far it pushes in by the end (1.05–1.25)' },
    toward: { type: 'string', enum: ['center', 'left', 'right', 'top', 'bottom'], default: 'center' },
    in: { type: 'number', optional: true, description: 'For a clip: seconds into it' },
  },
  build({ src, dur, zoom, toward, in: inn }, f) {
    const [dx, dy] = TOWARD[toward];
    // the edge it drifts toward stays inside the frame: drift no further than the zoom has grown past it
    const room = (zoom - 1) / 2;
    const video = !/\.(png|jpe?g|webp|gif|avif|svg)$/i.test(src);
    return {
      dur,
      elements: [
        {
          id: 'shot',
          type: video ? 'video' : 'image',
          props: { src, ...(video ? { in: inn ?? 0 } : {}), x: f.width / 2, y: f.height / 2, w: f.width, h: f.height, fit: 'cover' },
          bleed: true,
          anim: [
            { prop: 'scale', from: 1, to: zoom, dur, ease: 'inOutSine' },
            ...(dx ? [{ prop: 'x', to: f.width / 2 - dx * f.width * room * 0.9, dur, ease: 'inOutSine' }] : []),
            ...(dy ? [{ prop: 'y', to: f.height / 2 - dy * f.height * room * 0.9, dur, ease: 'inOutSine' }] : []),
          ],
        },
      ],
    };
  },
} satisfies Recipe;
