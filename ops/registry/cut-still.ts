// Cards cut from a still (ops/still-cut.ts): cut_still draws parts of a frame's still at the size they are shown, as the
// Studio's feedback toolbar cards are. Part of the operation registry (DP6): ops/registry.ts lists these in OPERATIONS.
import fs from 'node:fs';
import path from 'node:path';
import { rpcOperation, type Operation } from '../operation.ts';
import { cutStill, type Cut } from '../still-cut.ts';
import { rel } from './inputs.ts';

export const CUT_STILL_OPERATIONS: Operation[] = [
  rpcOperation('cut_still', {
    fr: 'FR4',
    description:
      "Cut parts out of a still (a PNG still wrote under out/), each drawn at the size it is shown: x, y, w, h in the frame's pixels (they may reach past its edges, which come out clear), width and height of the picture made. The Studio's feedback toolbar cards are made this way. Each cut is written once beside the still and read again after.",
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
  }),
];
