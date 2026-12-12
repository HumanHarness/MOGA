// Row 10 of the render-graph audit (docs/decisions/render-graph.md): the same change made through each edit operation
// leaves the same project. The monkey's steps (test/monkey/catalogue.ts) run as they are; after each one that one
// operation can say another way, it is undone and made the other way, and the compositions and the film's frame keys
// must be what the first way left. The ways: set_props, patch_composition and set_param for an element's props, set_param
// with t for keys put on a prop that had none;
// move_element for edit_elements' order (and back); put_composition for any change to one composition.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bakeFrameKeyer } from '../core/bake-key.ts';
import type { Doc, Layer } from '../core/types.ts';
import { frameKeys } from '../ops/frame-keys.ts';
import { registry } from '../ops/registry.ts';
import { flat, type Step } from './monkey/catalogue.ts';
import { monkeyProject, random } from './monkey/project.ts';

type Way = { name: string; steps: Step[] };

/** The other ways to make this step, given the composition it acts on as it was before. */
function ways(step: Step, before: Doc | undefined, after: Doc | undefined, name: string | undefined): Way[] {
  const out: Way[] = [];
  const i = step.input as Record<string, any>;
  if (step.op === 'edit_elements' && i.elements?.length === 1 && !i.align && !i.distribute && !i.script) {
    const { element, ...change } = i.elements[0] as Record<string, any>;
    const keys = Object.keys(change);
    const was = before && flat(before.elements as Layer[]).find((e) => e.id === element);
    if (keys.length === 1 && keys[0] === 'props' && !String(element).includes('@')) {
      const props = change.props as Record<string, unknown>;
      out.push({ name: 'set_props', steps: [{ op: 'set_props', input: { composition: i.composition, element, props } }] });
      out.push({
        name: 'patch_composition',
        steps: [
          {
            op: 'patch_composition',
            input: {
              name: i.composition,
              // an element with no props yet gets them whole (a patch adds only under a parent that is there)
              patch: !was?.props
                ? [{ op: 'add', path: `/elements/${element}/props`, value: Object.fromEntries(Object.entries(props).filter(([, v]) => v !== null)) }]
                : Object.entries(props).flatMap(([k, v]) =>
                    v === null
                      ? k in was.props!
                        ? [{ op: 'remove', path: `/elements/${element}/props/${k}` }]
                        : []
                      : [{ op: 'add', path: `/elements/${element}/props/${k}`, value: v }],
                  ),
            },
          },
        ],
      });
      // set_param names a prop as element_params lists it: a code element's or component's without its prefix
      if (Object.values(props).every((v) => v !== null))
        out.push({
          name: 'set_param',
          steps: Object.entries(props).map(([k, v]) => ({
            op: 'set_param',
            input: { composition: i.composition, element, name: k.replace(/^(param|attr):/, ''), value: v },
          })),
        });
    }
    // keys put on a prop that had none, one stop at a time
    if (keys.length === 1 && keys[0] === 'keyframes' && !String(element).includes('@')) {
      const [[prop, stops]] = Object.entries(change.keyframes as Record<string, { t: number; v: unknown; ease?: unknown }[] | null>);
      // one stop alone differs by design (core/params.ts paramSegments): set_param holds its value from the start, a
      // keyframes list moves there from where the prop rests
      // set_param puts a stop on a whole frame, so stops between frames are another motion
      const fps = Number(before?.meta?.fps) || 30;
      const whole = !!stops?.every((st) => Math.abs(st.t * fps - Math.round(st.t * fps)) < 1e-9);
      if (stops && stops.length > 1 && whole && !was?.anim?.some((a) => a.prop === prop) && Object.keys(change.keyframes).length === 1)
        out.push({
          name: 'set_param keys',
          steps: stops.map((st) => ({
            op: 'set_param',
            input: {
              composition: i.composition,
              element,
              name: prop.replace(/^(param|attr):/, ''),
              t: st.t,
              value: st.v,
              ...(st.ease !== undefined ? { ease: st.ease } : {}),
            },
          })),
        });
    }
    if (keys.length === 1 && keys[0] === 'order')
      out.push({ name: 'move_element', steps: [{ op: 'move_element', input: { composition: i.composition, element, to: change.order } }] });
  }
  if (step.op === 'move_element' && i.to && i.element)
    out.push({
      name: 'edit_elements order',
      steps: [{ op: 'edit_elements', input: { composition: i.composition, elements: [{ element: i.element, order: i.to }] } }],
    });
  if (name && after) out.push({ name: 'put_composition', steps: [{ op: 'put_composition', input: { name, composition: after } }] });
  return out;
}

/** The composition one step changes, when it names one and acts on it alone. */
const SINGLE = new Set([
  'edit_elements',
  'patch_composition',
  'move_element',
  'set_motion',
  'stagger_layers',
  'add_adjustment',
  'add_code',
  'nest_composition',
  'use_template',
]);

for (const seed of [1, 2, 3]) {
  test(`monkey ${seed}: a change made another way leaves the same compositions and frame keys`, async () => {
    const p = await monkeyProject({
      'clip.mp4': Buffer.from('video one'),
      'clip2.mp4': Buffer.from('video two'),
      'pic.png': Buffer.from('picture one'),
      'pic2.png': Buffer.from('picture two'),
    });
    const run = (op: string, input: Record<string, unknown>) => registry.run(op, input, p.ctx);
    const state = () => {
      const c = p.ctx.project.compiled({ composition: 'film' });
      const ns = Array.from({ length: c.frames }, (_, n) => n);
      return {
        docs: Object.fromEntries(p.names().map((n) => [n, p.read(n)])),
        keys: JSON.stringify({ bake: ns.map(bakeFrameKeyer(c, 'light')), render: frameKeys(c, ns, { scale: 1, quality: 97, alpha: true, dir: p.dir }) }),
      };
    };
    const tried: Record<string, number> = {};
    const skipped: Record<string, number> = {};
    try {
      const r = random(seed);
      for (let i = 0; i < 300; i++) {
        const was = state();
        const { step, label } = await p.step(r, i);
        const now = state();
        if (JSON.stringify(now.docs) === JSON.stringify(was.docs)) continue;
        const input = step.input as Record<string, any>;
        const name: string | undefined = SINGLE.has(step.op) ? (input.composition ?? input.name) : undefined;
        // it changed that composition alone (a nested composition made by nest_composition is another file)
        const changed = Object.keys({ ...was.docs, ...now.docs }).filter((n) => was.docs[n] !== now.docs[n]);
        const single = name !== undefined && changed.length === 1 && changed[0] === name;
        const parse = (s: string | undefined) => (s === undefined ? undefined : (JSON.parse(s) as Doc));
        // commits on top of the state before the step: the step's own, or the last way's
        let applied = 1;
        for (const way of ways(step, parse(was.docs[name ?? '']), single ? parse(now.docs[name!]) : undefined, single ? name : undefined)) {
          // back to before the step, then the other way
          for (let k = 0; k < applied; k++) await run('undo', {});
          assert.deepEqual(state().docs, was.docs, `${label}: undo did not go back`);
          // set_param takes only the values element_params lists for the element, as it was
          if (way.name.startsWith('set_param')) {
            const first = way.steps[0]!.input as { composition: string; element: string };
            const listed = (await run('element_params', { composition: first.composition, element: first.element, stops: false }).catch(() => ({
              params: [],
            }))) as { params: { name: string }[] };
            const names = new Set(listed.params.map((x) => x.name));
            if (!way.steps.every((s) => names.has(String(s.input.name)))) {
              skipped[way.name] = (skipped[way.name] ?? 0) + 1;
              await run(step.op, step.input);
              assert.deepEqual(state().docs, now.docs, `${label}: made again, it left other compositions`);
              applied = 1;
              continue;
            }
          }
          for (const s of way.steps)
            await run(s.op, s.input).catch((e: Error) => assert.fail(`${label}: ${way.name} ${JSON.stringify(s.input)} was refused: ${e.message}`));
          applied = way.steps.length;
          const other = state();
          assert.deepEqual(other.docs, now.docs, `${label}: ${way.name} left other compositions`);
          assert.equal(other.keys, now.keys, `${label}: ${way.name} left other frame keys`);
          tried[way.name] = (tried[way.name] ?? 0) + 1;
        }
      }
    } finally {
      p.remove();
    }
    console.log(`monkey ${seed}: ways tried ${JSON.stringify(tried)}, not listed by element_params ${JSON.stringify(skipped)}`);
  });
}
