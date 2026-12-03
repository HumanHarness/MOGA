// A clip in a corner over the main picture, like a face cam or a second angle: inside the title-safe area, rounded and
// lifted off the picture, growing in and fading out quickly so it never fights the main shot.
import type { Recipe } from '../ops/recipes.ts';

export default {
  mode: 'edit',
  description:
    'Picture in picture: a clip in a corner over the main picture (a face cam, a second angle, a screen), inside the title-safe area, rounded with a shadow; grows in, fades out. Its own sound is left to the sequence.',
  params: {
    src: { type: 'string' },
    dur: { type: 'number', default: 5 },
    corner: { type: 'string', enum: ['bottom-right', 'bottom-left', 'top-right', 'top-left'], default: 'bottom-right' },
    size: { type: 'number', default: 0.3, description: 'Its width as a share of the frame (0.2–0.45)' },
    in: { type: 'number', optional: true, description: 'Seconds into the clip' },
  },
  build({ src, dur, corner, size, in: inn }, f) {
    const w = Math.round(f.width * size);
    const h = Math.round((w * 9) / 16);
    const right = corner.endsWith('right');
    const bottom = corner.startsWith('bottom');
    const x = right ? f.safe.right - w / 2 : f.safe.left + w / 2;
    const y = bottom ? f.safe.bottom - h / 2 : f.safe.top + h / 2;
    const video = !/\.(png|jpe?g|webp|gif|avif|svg)$/i.test(src);
    return {
      dur,
      elements: [
        {
          id: 'pip',
          type: video ? 'video' : 'image',
          props: { src, ...(video ? { in: inn ?? 0 } : {}), x, y, w, h, fit: 'cover', radius: '{md.sys.shape.corner.large}', shadow: true },
          motion: [
            { use: 'grow', at: 0 },
            { use: 'fade-out', at: Math.max(0.8, dur - 0.4) },
          ],
        },
      ],
    };
  },
} satisfies Recipe;
