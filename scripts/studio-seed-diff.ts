// A project for the compare tab's play bar (studio/test/compare-ranges.test.tsx): the Tobs example whose latest version,
// one agent commit, moves an entrance later (sub), cuts an element short (url), restyles one (logo) and adds one
// (badge), so the bar lights changed, removed, changed and added stretches. Prints the project's folder.
//   node scripts/studio-seed-diff.ts   then   node scripts/studio-bench.ts --project <dir> --port 8790
import fs from 'node:fs';
import path from 'node:path';
import { createContext } from '../ops/context.ts';
import * as history from '../ops/history.ts';
import { setInTeaser } from './studio-seed-film.ts';
import { tmpProject } from '../test/helpers.ts';

const dir = tmpProject();
const ctx = createContext(dir);
await setInTeaser(ctx, 'logo', 'size', '{150}');
/** Changes one part of the teaser as text; each `from` stands in it once. */
const edit = (part: string, ...edits: [from: string, to: string][]) => {
  const f = path.join(dir, 'compositions/teaser', part);
  let tsx = fs.readFileSync(f, 'utf8');
  for (const [from, to] of edits) {
    if (tsx.split(from).length !== 2) throw new Error(`${part}: ${JSON.stringify(from)} is not there once`);
    tsx = tsx.replace(from, () => to);
  }
  fs.writeFileSync(f, tsx);
};
// the agent's change: the subtitle's entrance, the url's end, the logo's size and a badge in the team, in one change
await history.around(ctx.project, { author: { kind: 'agent' }, op: 'put_composition', message: '改合成 teaser' }, () => {
  edit('intro-frame.tsx', ['{ at: 0.6, value: 650 }', '{ at: 1.4, value: 650 }'], ['{ at: 1.3, value: 610,', '{ at: 2.1, value: 610,']);
  edit(
    'endcard-frame.tsx',
    ['size={150}', 'size={190}'],
    ['color="{md.sys.color.on-primary}"\n        duration={2.6667}', 'color="{md.sys.color.on-primary}"\n        duration={1.5}'],
  );
  edit('team-frame.tsx', ['<Group id="root">', '<Group id="root">\n    <Text id="badge" text="NEW" size={72} x={960} y={160} start={1.2} duration={1.2} />']);
});
ctx.renderer.close();
console.log(dir);
process.exit(0);
