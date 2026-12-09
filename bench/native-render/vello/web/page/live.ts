// Display lists made in the page, frame by frame, from the composition as the Studio has it: the stage server's
// document (/api/stage), compiled by MOGA's core, read at a frame by display-list.ts. build.ts bundles this into
// live.js with the natives' sources (natives.gen.ts, which it writes).
import { compile } from '../../../../../core/core.ts';
import type { DocV1, TokenTree } from '../../../../../core/types.ts';
import { frameAt, registerNatives, setMediaRoot } from '../../../moga/display-list.ts';
import { source } from './natives.gen.ts';

registerNatives(source);

/** The composition, compiled, and a function giving frame f's display list. */
export async function open(composition: string, dir: string) {
  setMediaRoot(dir);
  const r = await fetch('/api/stage?composition=' + encodeURIComponent(composition));
  if (!r.ok) throw new Error(`composition ${composition}: ${r.status}`);
  const { doc, tokens } = (await r.json()) as { doc: DocV1; tokens: TokenTree };
  let c = compile(doc, tokens);
  return {
    get meta() {
      return c.meta;
    },
    /** how many frames it has */
    get frames() {
      return c.frames;
    },
    /** frame f's display list, as display-list.ts writes one line */
    frame: (f: number) => frameAt(c, f),
    /** a changed document (an edit): later frames read it */
    update: (d: DocV1, t: TokenTree = tokens) => {
      c = compile(d, t);
    },
  };
}
