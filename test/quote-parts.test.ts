// A quoted moment cut into what a person sees and may take out (#1722): each part's words are the ones the message
// carries (prompt_preview beside chat_send's own quotePart), and a quote with a part taken out no longer brings it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { tmpProject } from './helpers.ts';
import { rng } from '../scripts/ui-perf/model.ts';
import { without, type Moment, type Part } from '../studio/features/quote-parts.ts';
import type { PromptParts } from '../core/types.ts';

const SOURCE = `export default (
  <Composition id="many" width={960} height={540} fps={30} duration={8}>
${Array.from({ length: 16 }, (_, i) => `    <Rect id="r${i}" x={${i * 10}} y={20} w={10} h={10} start={${i % 4}} duration={${2 + (i % 3)}} opacity={[{ at: 0, value: 0 }, { at: 1, value: 1 }]} />`).join('\n')}
  </Composition>
);
`;

/** What a page draws in the region: taken out with it. */
const PAGE = {
  element: 'page',
  page: 'pages/a.html',
  region: { x: 1, y: 2, w: 30, h: 40 },
  parts: [{ is: 'html' as const, name: 'div#a', text: 'A', box: { x: 1, y: 2, w: 9, h: 9 } }],
};

test('seeded: every chip says what is sent, and taking one out takes exactly it out', async () => {
  const dir = tmpProject();
  fs.writeFileSync(path.join(dir, 'compositions/many.tsx'), SOURCE);
  const { createContext } = await import('../ops/context.ts');
  const { registry } = await import('../ops/registry.ts');
  const ctx = createContext(dir);
  await registry.run('convert_project', {}, ctx);
  const read = async (q: Moment) => {
    const r = (await registry.run('prompt_preview', { quotes: [q] }, ctx)) as { quotes: string[]; parts: (PromptParts | null)[] };
    return { text: r.quotes[0]!, parts: r.parts[0]! };
  };
  const names = (x: PromptParts) => [...x.elements.map((e) => e.id), ...x.more];
  for (let seed = 1; seed <= 40; seed++) {
    const r = rng(seed);
    const at = r.int(0, 5);
    const picks = [...new Set(Array.from({ length: r.int(0, 4) }, () => `r${r.int(0, 15)}`))];
    let q: Moment = {
      kind: 'moment',
      composition: 'many',
      t: at,
      ...(r.next() < 0.6 ? { to: at + r.int(1, 3) } : {}),
      ...(picks.length ? { layers: picks } : {}),
      ...(r.next() < 0.5 ? { region: { x: 1, y: 2, w: 30, h: 40 }, inPage: [PAGE] } : {}),
      ...(picks.length && r.next() < 0.5 ? { keys: picks.map((id) => ({ keys: `many/${id}`, value: 'opacity', at: [0, 1] })) } : {}),
    };
    for (let step = 0; step < 6; step++) {
      const now = await read(q);
      const why = `seed ${seed} step ${step} ${JSON.stringify(q)}\n${now.text}`;
      for (const words of [now.parts.time, now.parts.region, ...now.parts.pages, ...now.parts.keys, ...now.parts.elements.flatMap((e) => e.text.split('\n'))])
        if (words !== undefined) assert.ok(words && now.text.includes(words), `${words}\n${why}`);
      const here = names(now.parts);
      const choices: Part[] = [
        ...(here.length > 1 ? here.map((id) => ({ kind: 'element' as const, id })) : []),
        ...(q.region ? [{ kind: 'region' as const }] : []),
        ...(q.keys ?? []).map((_, index) => ({ kind: 'keys' as const, index })),
      ];
      if (!choices.length) break;
      const part = r.pick(choices);
      const next = without(q, part, here);
      const after = await read(next);
      const left = names(after.parts);
      if (part.kind === 'element') {
        assert.deepEqual([...left].sort(), here.filter((x) => x !== part.id).sort(), why);
        assert.ok(!after.parts.keys.some((k) => k.includes(`many/${part.id}"`)), why);
      } else assert.deepEqual(left, here, why);
      assert.equal(after.parts.pages.length, after.parts.region ? 1 : 0, why);
      assert.equal(!!after.parts.region, part.kind !== 'region' && !!q.region, why);
      if (part.kind === 'keys') assert.equal(after.parts.keys.length, now.parts.keys.length - 1, why);
      assert.equal(after.parts.time.includes(' to="'), now.parts.time.includes(' to="'), why);
      q = next;
    }
  }
});
