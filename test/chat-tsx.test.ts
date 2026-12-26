// On a composition written in TSX, what a quote or mention gives the agent: the file, the lines and the times of what was
// picked, only its own lines, and an @-mentioned composition's source (issues #1749, #1791).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { jsonProject } from './helpers.ts';

test('on a composition written in TSX, a moment, a note and a mention cite the file, lines and times; only what was picked brings its lines', async () => {
  const { createContext } = await import('../ops/context.ts');
  const { registry } = await import('../ops/registry.ts');
  const tsx = createContext(jsonProject());
  await registry.run('convert_project', {}, tsx);
  const go = (name: string, input: Record<string, unknown>): Promise<any> => registry.run(name, input, tsx);
  const n = await go('add_note', { composition: 'teaser', t: 1, element: 'intro/intro-look/intro-frame/intro-world/sub', text: '副标题换成 primary' });
  const shown = await go('prompt_preview', {
    composition: 'teaser',
    quotes: [
      { kind: 'moment', composition: 'teaser', t: 0.3, layers: ['kicker'] },
      { kind: 'moment', composition: 'teaser', t: 1, to: 2 },
      { kind: 'note', composition: 'teaser', id: n.id },
    ],
    refs: [
      { kind: 'layer', id: 'url', composition: 'teaser' },
      { kind: 'composition', id: 'teaser' },
      // a node of a layer, and one of its values, picked by opening the layer in @ (palette-drill.tsx)
      { kind: 'layer', id: 'url', composition: 'teaser', node: 'glow', param: 'radius' },
    ],
  });
  const [picked, stretch, note] = shown.quotes;
  assert.match(picked, /^<moment composition="teaser" t="0\.300" frame="9" file="compositions\/teaser\.tsx" trail="none">/);
  assert.match(
    picked,
    /<element id="kicker" tag="Rect" file="compositions\/teaser\/intro-frame\.tsx" lines="5-13" time="0–3\.167s" own="0\.300s">\n *5\| +<Rect\n/,
  );
  // the others on screen: one line each, no source
  assert.match(picked, /<also-here>\n {4}intro Group lines=19-27 time=0–3\.167s own=0\.300s\n/);
  assert.ok(!picked.includes('id="headline"'));
  assert.match(
    stretch,
    /<here>\n[^<]*headline Text "Team of Bots" file=compositions\/teaser\/intro-frame\.tsx lines=14-28 time=0–3\.167s in-range=1\.000–2\.000s own=1\.000–2\.000s\n/,
  );
  assert.match(
    note,
    /^<note id="[^"]+" composition="teaser" t="1" element="intro\/intro-look\/intro-frame\/intro-world\/sub"[^>]*>副标题换成 primary\n {2}<element id="sub" tag="Text" file="compositions\/teaser\/intro-frame\.tsx" lines="29-39"/,
  );
  assert.match(
    shown.refs[0],
    /^<mention kind="element" composition="teaser" file="compositions\/teaser\/endcard-frame\.tsx" id="url" tag="Text" lines="\d+-\d+" time="8–10\.667s">\n\d+\| +<Text\n/,
  );
  assert.match(
    shown.refs[1],
    /^<mention kind="composition" name="teaser" file="compositions\/teaser\.tsx" title="Tobs teaser" size="1920x1080" duration="10\.666667" elements="\d+" open-notes="1">\nimport [\s\S]*\nexport const meta = [^\n]*\n[\s\S]*\n\);\n<\/mention>$/,
  );
  assert.match(
    shown.refs[2],
    /^<mention kind="element" composition="teaser" file="compositions\/teaser\/endcard-frame\.tsx" id="url" node="glow" param="radius" tag="Text"/,
  );
  const { POINT_STYLE } = await import('../agent/tsx-pointed.ts');
  const c = tsx.chats.create('deepseek', 'teaser');
  const prompt = tsx.chats.compose(c, {
    id: 'm',
    role: 'user',
    text: '看看',
    at: new Date().toISOString(),
    quotes: [{ kind: 'moment', composition: 'teaser', t: 9.8, layers: ['kicker', 'url'] }],
  } as never);
  // a first message that points at something gets the composition's header, so each picked element brings its lines
  assert.match(prompt, /<composition-now name="teaser" format="tsx" [^>]*\/>/);
  assert.match(prompt, /<element id="kicker" tag="Rect" file="compositions\/teaser\/intro-frame\.tsx" lines="5-13" time="0–3\.167s">\n *5\| +<Rect/);
  assert.match(
    prompt,
    /<element id="url" tag="Text" file="compositions\/teaser\/endcard-frame\.tsx" lines="\d+-\d+" time="8–10\.667s" own="1\.800s">\n *\d+\| +<Text/,
  );
  // with the whole source in the prompt, lines it already carries are not given again; lines past its cut are
  POINT_STYLE.index = 'whole';
  try {
    const whole = tsx.chats.compose(c, {
      id: 'm',
      role: 'user',
      text: '看看',
      at: new Date().toISOString(),
      quotes: [{ kind: 'moment', composition: 'teaser', t: 9.8, layers: ['kicker', 'url'] }],
    } as never);
    assert.match(whole, /<element id="kicker" tag="Rect" file="compositions\/teaser\/intro-frame\.tsx" lines="5-13" time="0–3\.167s">\n *5\| +<Rect/);
    assert.match(
      whole,
      /<element id="url" tag="Text" file="compositions\/teaser\/endcard-frame\.tsx" lines="\d+-\d+" time="8–10\.667s" own="1\.800s">\n *\d+\| +<Text/,
    );
  } finally {
    POINT_STYLE.index = 'auto';
  }
});

test('a note or a quote about a node of a layer names the node, with its own lines, on the layer it cites', async () => {
  const fs = await import('node:fs');
  const path = await import('node:path');
  const { createContext } = await import('../ops/context.ts');
  const { registry } = await import('../ops/registry.ts');
  const dir = jsonProject();
  fs.mkdirSync(path.join(dir, 'media'), { recursive: true });
  for (const f of ['coffee', 'street'])
    fs.copyFileSync(path.join(import.meta.dirname, `../examples/sample/media/${f}.webp`), path.join(dir, `media/${f}.webp`));
  const ctx = createContext(dir);
  await registry.run('convert_project', {}, ctx);
  // layers with graphs: title is plate and words drawn, then a shadow (engine/fixture/source/layers.tsx)
  fs.copyFileSync(new URL('../engine/fixture/source/layers.tsx', import.meta.url), path.join(dir, 'compositions', 'layers.tsx'));
  const go = (name: string, input: Record<string, unknown>): Promise<any> => registry.run(name, input, ctx);
  const n = await go('add_note', { composition: 'layers', t: 1, element: 'title', node: 'title-shadow', text: '影子再淡一点' });
  const shown = await go('prompt_preview', {
    composition: 'layers',
    quotes: [
      { kind: 'note', composition: 'layers', id: n.id },
      { kind: 'moment', composition: 'layers', t: 1, layers: ['title'], nodes: ['title/title-shadow'] },
    ],
  });
  const [note, moment] = shown.quotes;
  const cited = /\n {2}<element id="title" tag="Layer" nodes="title-shadow \(line 25\)" lines="\d+-\d+"/;
  assert.match(note, /^<note id="[^"]+" composition="layers" t="1" element="title" nodes="title\/title-shadow"[^>]*>影子再淡一点/);
  assert.match(note, cited);
  assert.match(moment, /^<moment composition="layers" t="1\.000"/);
  assert.match(moment, cited);
  // the layer's own nodes are in its lines: not named again among the others on screen
  assert.ok(!/^ {4}plate /m.test(moment) && /^ {4}badge Layer/m.test(moment));
  // over a stretch, the node's keyframes inside it, in the layer's time
  const file = path.join(dir, 'compositions', 'layers.tsx');
  fs.writeFileSync(
    file,
    fs.readFileSync(file, 'utf8').replace('opacity={0.45}', 'opacity={[{ at: 0.5, value: 0.2 }, { at: 1.5, value: 0.45 }, { at: 2.5, value: 0.6 }]}'),
  );
  const over = await go('prompt_preview', {
    composition: 'layers',
    quotes: [{ kind: 'moment', composition: 'layers', t: 1, to: 2, layers: ['title'], nodes: ['title/title-shadow'] }],
  });
  assert.match(over.quotes[0], /nodes="title-shadow \(line 25\)"[^\n]*>\n {4}<keys node="title-shadow" value="opacity" at="1\.5"\/>\n/);
  // brief, as an earlier turn carries it: the node is still named
  assert.match(
    ctx.chats.quotePart([], { kind: 'moment', composition: 'layers', t: 1, layers: ['title'], nodes: ['title/title-shadow'] }, true),
    /elements="title" nodes="title\/title-shadow"/,
  );
});

test('the first message, mentions and selections fold large keyframe lists', async () => {
  const { createContext } = await import('../ops/context.ts');
  const { registry } = await import('../ops/registry.ts');
  const { denseFixture } = await import('../scripts/bench-dense.ts');
  const tsx = createContext(denseFixture(jsonProject(), process.cwd()));
  const c = tsx.chats.create('deepseek', 'dense');
  const opening = tsx.chats.compose(c, { id: 'm', role: 'user', text: '看看', at: new Date().toISOString() } as never);
  const shown = (await registry.run(
    'prompt_preview',
    { composition: 'dense', quotes: [{ kind: 'moment', composition: 'dense', t: 22, layers: ['pic7'] }], refs: [{ kind: 'composition', id: 'dense' }] },
    tsx,
  )) as { quotes: string[]; refs: string[] };
  for (const text of [opening, shown.quotes[0]!, shown.refs[0]!]) {
    assert.match(text, /21–24s pictures\/pic7/);
    assert.doesNotMatch(text, /180 keys/);
    assert.doesNotMatch(text, /at:\s*0\.016667/);
  }
  assert.doesNotMatch(shown.quotes[0]!, /pic0/);
});

test('a picture in the moment pointed at says what it shows, or that nobody has described it', async () => {
  const { createContext } = await import('../ops/context.ts');
  const { registry } = await import('../ops/registry.ts');
  const dir = jsonProject();
  fs.mkdirSync(path.join(dir, 'media'), { recursive: true });
  for (const f of ['coffee', 'street'])
    fs.copyFileSync(path.join(import.meta.dirname, `../examples/sample/media/${f}.webp`), path.join(dir, `media/${f}.webp`));
  const ctx = createContext(dir);
  await registry.run('convert_project', {}, ctx);
  const go = (name: string, input: Record<string, unknown>): Promise<any> => registry.run(name, input, ctx);
  fs.writeFileSync(
    path.join(dir, 'compositions/shots.tsx'),
    `export default (
  <Composition id="shots" duration={2} fps={30} height={1080} width={1920}>
    <Image id="cup" h={400} src="media/coffee.webp" w={600} />
    <Image id="other" h={400} src="media/street.webp" w={600} />
  </Composition>
);
`,
  );
  await go('describe', { ref: 'media:media/coffee.webp', text: 'A cup of coffee on a wooden table' });
  const { quotes } = await go('prompt_preview', { composition: 'shots', quotes: [{ kind: 'moment', composition: 'shots', t: 1, layers: ['cup', 'other'] }] });
  assert.match(quotes[0], /<shows element="cup" src="media\/coffee\.webp">[^<]*A cup of coffee on a wooden table[^<]*<\/shows>/);
  assert.match(quotes[0], /<shows element="other" src="media\/street\.webp">not described yet<\/shows>/);
});
