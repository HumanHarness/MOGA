// Cards cut from a still (ops/still-cut.ts): cut_still draws parts of a frame's still at the size they are shown, as the
// Studio's feedback toolbar cards are. Part of the operation registry (DP6): ops/registry.ts lists these in OPERATIONS.
import fs from 'node:fs';
import path from 'node:path';
import type { Operation } from '../operation.ts';
import { cutStill, MAX_CUT, type Cut } from '../still-cut.ts';
import { rel } from './inputs.ts';

export const CUT_STILL_OPERATIONS: Operation[] = [
  {
    name: 'cut_still',
    fr: 'FR4',
    description:
      "Cut parts out of a still (a PNG still wrote under out/), each drawn at the size it is shown: x, y, w, h in the frame's pixels (they may reach past its edges, which come out clear), width and height of the picture made. The Studio's feedback toolbar cards are made this way. Each cut is written once beside the still and read again after.",
    input: {
      type: 'object',
      required: ['file', 'cuts'],
      properties: {
        file: { type: 'string', description: 'A still, as still returned it: out/…png' },
        of: {
          type: 'number',
          exclusiveMinimum: 0,
          description: "The width of the frame the cuts are measured in (the composition's; a still may be drawn smaller). Default: the still's own.",
        },
        cuts: {
          type: 'array',
          minItems: 1,
          maxItems: 64,
          items: {
            type: 'object',
            required: ['x', 'y', 'w', 'h', 'width', 'height'],
            properties: {
              x: { type: 'number' },
              y: { type: 'number' },
              w: { type: 'number', exclusiveMinimum: 0 },
              h: { type: 'number', exclusiveMinimum: 0 },
              width: { type: 'integer', minimum: 1, maximum: MAX_CUT },
              height: { type: 'integer', minimum: 1, maximum: MAX_CUT },
            },
          },
        },
      },
    },
    positional: ['file'],
    writes: true,
    idempotent: true,
    run: (ctx, i) => {
      const file = path.resolve(ctx.project.dir, String(i.file));
      const out = path.resolve(ctx.outDir);
      if (!file.startsWith(out + path.sep) || !file.endsWith('.png')) throw new Error(`${i.file}: not a still under out/ (a .png still wrote)`);
      if (!fs.existsSync(file)) throw new Error(`${i.file}: no such still`);
      return cutStill(file, i.cuts as Cut[], i.of as number | undefined).map((f) => ({ file: rel(ctx, f) }));
    },
  },
];
