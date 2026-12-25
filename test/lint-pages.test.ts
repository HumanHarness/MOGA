// What the compiler says about the page an <Html> names (engine/format/src/html_page.rs) reaches whoever lints the film:
// a page that would differ from render to render, and parameters the page does not know.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { Lint } from '../core/chat-rpc.ts';
import { createContext } from '../ops/context.ts';
import { registry } from '../ops/registry.ts';
import { editFilm } from './film.ts';
import { filmProject } from './helpers.ts';

const PAGE = `<!doctype html>
<script type="application/moga+json">{ "params": { "size": { "type": "number", "default": 4 } } }</script>
<script src="https://example.com/lib.js"></script>
<script>new Worker('w.js');</script>
`;

test('lint says what is wrong with the pages of a TSX film, in its folder form too', async () => {
  const ctx = createContext(filmProject());
  const write = (rel: string, text: string) => {
    const file = path.join(ctx.project.dir, rel);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text);
  };
  write('pages/one.html', PAGE);
  write('pages/two/index.html', PAGE);
  const found = async (src: string, attrs: string) => {
    const line = `    <Html id="page" src="${src}" w={100} h={100} ${attrs} />\n`;
    editFilm(ctx.project.dir, (s) => s.replace(/ {4}<Html id="page".*\n/, '').replace('  </Composition>', `${line}  </Composition>`));
    const { issues } = (await registry.run('lint', { composition: 'teaser' }, ctx)) as Lint;
    return issues.filter((x) => x.rule.startsWith('html/')).map((x) => x.rule);
  };
  assert.deepEqual((await found('pages/one.html', 'param:size={6}')).sort(), ['html/clock', 'html/network']);
  assert.deepEqual((await found('pages/two', 'param:size="big" param:other={1}')).sort(), [
    'html/clock',
    'html/network',
    'html/param-type',
    'html/param-unknown',
  ]);
});
