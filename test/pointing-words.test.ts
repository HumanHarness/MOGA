// Everything a person can point at in a message (a quote, an @-mention) or a note (add_note) reaches the agent: each
// field the tools take is either said in the words the agent reads, brief (an earlier turn) and in full (this turn),
// or listed here with what carries it instead. A field added to QUOTES, REFS or add_note without either fails here, so
// what was picked is never dropped on its way to the agent (docs/decisions/feedback.md#agent-words-complete). The chips
// that show these on hover read the same words (prompt_preview).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { tmpProject } from './helpers.ts';
import { QUOTES, REFS } from '../core/chat-turn-rpc.ts';
import { noteInputs } from '../core/note-rpc.ts';

/** A field either said (`said`: what the words must hold, brief and in full) or carried another way (`by`: why). */
type Rule = { said: RegExp; full?: RegExp } | { by: string };

const IN_PAGE = [
  {
    element: 'chart',
    page: 'pages/chart.html',
    region: { x: 5, y: 10, w: 150, h: 100 },
    parts: [{ is: 'html', name: 'rect.bar', text: '2024', box: { x: 20, y: 30, w: 40, h: 50 } }],
  },
];
const PAGE_SAID = /<in-page element="chart" page="pages\/chart\.html" region="5,10,150,100[^]*rect\.bar "2024" box 20,30,40,50/;
const MOMENT = {
  kind: 'moment',
  composition: 'layers',
  t: 1,
  to: 2,
  region: { x: 10, y: 20, w: 300, h: 200 },
  inPage: IN_PAGE,
  layers: ['title'],
  nodes: ['title/title-shadow'],
  track: 'V1',
  keys: [{ keys: 'layers/title', value: 'opacity', at: [0, 0.8] }],
};

const QUOTE_RULES: Record<string, Rule> = {
  kind: { by: 'the tag: <quote>, <moment>, <note>, <example>' },
  message: { by: 'the earlier message quoted, whose text is said (excerpt otherwise)' },
  excerpt: { by: 'said as the <quote> text (chat.test.ts)' },
  composition: { said: /composition="layers"/ },
  on: { by: 'a note on a library item: noteOnTag (chat.test.ts)' },
  t: { said: /t="1\.000"/ },
  to: { said: /to="2\.000"/ },
  region: { said: /region="x 10, y 20, w 300, h 200/ },
  inPage: { said: PAGE_SAID },
  layers: { said: /elements="title"/, full: /<element id="title"/ },
  nodes: { said: /nodes="title\/title-shadow"/, full: /<element id="title" tag="Layer" nodes="title-shadow \(line 25\)"/ },
  track: { said: /track="V1"/, full: /<moment / },
  keys: { said: /<keys element="layers\/title" value="opacity" at="0, 0\.8"\/>/ },
  id: { by: 'a note or an example by its id: <note id>, <example id> (chat.test.ts)' },
};

const NOTE = {
  composition: 'layers',
  t: 1,
  to: 2,
  element: 'title',
  node: 'title-shadow',
  nodes: ['title-glow'],
  inPage: IN_PAGE,
  text: '影子再淡一点',
  refines: 'n-earlier',
  tags: ['色彩', '暗部'],
  verdict: 'bad',
  mentions: ['asset:logo'],
};
const NOTE_RULES: Record<string, Rule> = {
  composition: { said: /composition="layers"/ },
  t: { said: /t="1"/ },
  to: { said: /to="2"/ },
  inPage: { said: PAGE_SAID },
  text: { said: /影子再淡一点/ },
  element: { said: /element="title"/, full: /<element id="title"/ },
  elements: { by: 'several layers: elements="…" (chat.test.ts)' },
  node: { said: /nodes="title\/title-shadow/, full: /<element id="title" tag="Layer" nodes="title-shadow \(line 25\)/ },
  nodes: { said: /nodes="title\/title-shadow, title\/title-glow"/, full: /nodes="title-shadow \(line 25\), title-glow \(line 26\)"/ },
  track: { by: 'a track composition: track="…" (chat.test.ts)' },
  keys: { by: 'become keys targets, said as <keys> (chat.test.ts)' },
  targets: { by: 'each becomes one of element, elements, node, keys or region above, as list_notes reads it' },
  time: { by: 'picks t and to from a target, said as t and to' },
  region: { by: 'said as region="x …" as a quote says it' },
  frame: { by: 'kept as the note picture, said as picture="…"' },
  on: { by: 'a note on a library item: noteOnTag (chat.test.ts)' },
  author: { said: /author="human"/ },
  held: { by: 'a held note reaches no agent until hand_feedback hands it over: nothing to say' },
  refines: { said: /refines="n-earlier"/ },
  about: { by: 'a step of the history, which must exist: said as change="…" beside author' },
  tags: { said: /tags="色彩, 暗部"/ },
  verdict: { said: /verdict="bad"/ },
  mentions: { said: /mentions="asset:logo"/ },
};

const REF_RULES: Record<string, Rule> = {
  kind: { said: /kind="element"/ },
  id: { said: /id="title"/ },
  scene: { by: 'a scene of a JSON composition: id="scene/…" (chat.test.ts)' },
  composition: { said: /composition="layers"/ },
  label: { by: "the chip's own words, the id being what the agent reads" },
  focus: { by: 'the tab open while writing: <looking-at> in place of <mention> (chat.test.ts)' },
  node: { said: /node="title-shadow"/ },
  param: { said: /param="blur"/ },
};

function covered(fields: object, rules: Record<string, Rule>, what: string) {
  const missing = Object.keys(fields).filter((k) => !(k in rules));
  assert.deepEqual(missing, [], `${what} takes ${missing.join(', ')} with no word for the agent: say it in the prompt and add it here`);
}

test('every field a quote, a mention or a note takes is said to the agent, brief and in full, or carried another way', async () => {
  covered(QUOTES.items.properties, QUOTE_RULES, 'a quote');
  covered(REFS.items.properties, REF_RULES, 'a mention');
  covered(noteInputs.add_note.properties, NOTE_RULES, 'add_note');

  const { createContext } = await import('../ops/context.ts');
  const { registry } = await import('../ops/registry.ts');
  const dir = tmpProject();
  const ctx = createContext(dir);
  await registry.run('convert_project', {}, ctx);
  fs.copyFileSync(new URL('../engine/fixture/source/layers.tsx', import.meta.url), path.join(dir, 'compositions', 'layers.tsx'));
  const go = (name: string, input: Record<string, unknown>): Promise<any> => registry.run(name, input, ctx);
  const check = (rules: Record<string, Rule>, brief: string, full: string, what: string) => {
    for (const [k, r] of Object.entries(rules)) {
      if (!('said' in r)) continue;
      assert.match(brief, r.said, `${what} ${k}, brief`);
      assert.match(full, r.full ?? r.said, `${what} ${k}, in full`);
    }
  };

  check(QUOTE_RULES, ctx.chats.quotePart([], MOMENT as never, true), ctx.chats.quotePart([], MOMENT as never), 'a moment');

  const n = await go('add_note', NOTE);
  const q = { kind: 'note', composition: 'layers', id: n.id } as const;
  check(NOTE_RULES, ctx.chats.quotePart([], q, true), ctx.chats.quotePart([], q), 'a note');

  const ref = { kind: 'layer', id: 'title', composition: 'layers', node: 'title-shadow', param: 'blur' } as const;
  const shown = await go('prompt_preview', { composition: 'layers', refs: [ref] });
  check(REF_RULES, shown.refs[0], shown.refs[0], 'a mention');
});
