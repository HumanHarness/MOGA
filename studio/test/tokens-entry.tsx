// A test-only entry: the app, plus F6, which sets up what tokens.test.tsx looks at on the standard seed
// (scripts/studio-seed.ts): a colour of the project's own, brand.primary, filed in the folder 品牌, and a second project
// 品牌规范 with tokens of its own (brand.primary in another colour, brand.sky) to copy in. What earlier runs left
// (copies brought in, tokens made, the tuned headline kept) goes first, so it can run again on the same project. The
// folder 品牌 shows last: the test waits for it.
import { keymap } from 'nsh';
import { rpc, op, server, type ProjectEntry } from '../api';
import { requestOperation } from '../operation-client.ts';
import { here } from '../scope';
import { loadProject } from '../store';
import { reloadTokens } from '../features/choices';
import '../App';

/** Tokens a run of the test makes in the open project. */
const MADE = ['{brand.primary-2}', '{brand.sky}', '{size.title}', '{brand.title}'];
const OTHER = '品牌规范';
/** The commit a tuned value kept in the history makes (the test's second part, edit_change). */
const KEPT = '接着改 intro › headline';

/** The colours follow the kit's (a token's value may be another token), each project's brand.primary a different one. */
async function setUp() {
  const s = here();
  for (const ref of MADE) await rpc('delete_token', { ref }, s).catch(() => {});
  // the headline tuned and kept by an earlier run: teaser goes back to before the first such commit, so the change it
  // tunes again shows as that change left it (History offers its edit only then)
  const kept = (await rpc('history', { limit: 200 }, s)).filter((c) => c.op === 'edit_change' && c.message === KEPT);
  if (kept.length) await rpc('restore', { commit: kept.at(-1)!.id, before: true, paths: ['compositions/teaser.json'] }, s);
  const other =
    (await rpc('list_projects', {}, s)).find((p) => p.name === OTHER && !p.missing) ?? (await op<ProjectEntry>('new_project', { name: OTHER, lang: 'zh' }, s));
  const otherBase = `${server()}/p/${other.id}`;
  for (const [ref, value] of [
    ['{brand.primary}', '{md.sys.color.tertiary}'],
    ['{brand.sky}', '{md.sys.color.secondary}'],
  ] as const) {
    const body = await (await requestOperation(otherBase, 'put_token', { ref, type: 'color', value })).json();
    if (!body.ok) throw new Error(body.error);
  }
  await rpc('put_token', { ref: '{brand.primary}', type: 'color', value: '{md.sys.color.primary}', name: '' }, s);
  await rpc('move_to_folder', { items: [{ kind: 'token', name: 'brand.primary' }], folder: '品牌' }, s);
  await s.run(loadProject);
  s.run(reloadTokens);
}

keymap.bind({ f6: () => void setUp() }, { when: 'always' });
