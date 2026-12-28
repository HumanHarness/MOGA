import { fpsOf } from '../../core/tsx-tree.ts';
import { findElement } from '../../core/tsx-attr.ts';
import { windowOf } from '../../core/tsx-time.ts';
import { compileTsx } from '../tsx-compile.ts';
import { prepareTsxAttrs } from '../tsx-nodes.ts';
import { applyTake, MAX_POINTS, performanceKeys, type PerformanceInput } from '../../core/performance-keys.ts';
import { rpcOperation, type Operation } from '../operation.ts';
import { mapping, take } from '../../core/performance-rpc.ts';
import { fingerprint } from '../../core/fingerprint.ts';
import { refused } from '../../core/error-code.ts';

export const PERFORMANCE_KEYS: Operation = {
  name: 'performance_keys',
  fr: 'FR1.1',
  description:
    'Turn one channel of recorded pointer, pen or MIDI input into editable numeric keyframes. Returns {value, count}. Pass value to set_tsx_attr on a numeric attribute to replace its entire animation. Read-only. Keep the takes to remap them or undo a retake.',
  input: {
    type: 'object',
    required: ['takes', 'channel'],
    properties: {
      ...mapping,
      takes: {
        type: 'array',
        minItems: 1,
        maxItems: 32,
        description: `Original from 0 and optional retakes on the same clock. At most ${MAX_POINTS} points total. Latest take wins until its end, exclusive except for the final instant of the original.`,
        items: take,
      },
    },
  },
  run: (_, i) => performanceKeys(i as PerformanceInput),
};

export const APPLY_TAKE = rpcOperation('apply_take', {
  fr: 'FR1.1',
  mutates: true,
  description:
    'Replace only [from, to) of existing numeric attributes in one TSX composition with one recording. Map each target separately. Times are milliseconds on each element’s clock. Returns the edited file like set_tsx_attrs. One undo restores all targets. Keep the original take to remap it.',
  positional: ['path'],
  run: async (ctx, i) => {
    const dir = ctx.project.dir;
    const targets = i.targets;
    if (targets.length * i.take.points.length > MAX_POINTS) throw new Error(`Use at most ${MAX_POINTS} points across all targets`);
    const seen = new Set<string>();
    const edit = prepareTsxAttrs(dir, i.path, (tree, base) => {
      if (i.expected !== undefined && fingerprint(base) !== i.expected) throw new Error('The composition changed after recording. Record the take again.');
      return targets.map((target) => {
        const { element, attr } = target;
        const hit = findElement(tree, element);
        if ('why' in hit) throw refused(hit);
        if (!hit.parent) throw new Error('Choose an element inside the composition');
        const id = hit.path.join('/') + '.' + attr;
        if (seen.has(id)) throw new Error(`Cannot map ${id} twice`);
        seen.add(id);
        const span = windowOf(tree, hit.path);
        if ('why' in span) throw refused(span);
        if (i.take.to / 1000 > span.end - span.start + 1e-9) throw new Error(`The take exceeds the duration of ${element}`);
        const src = hit.el.attrs[attr];
        if (!Object.hasOwn(hit.el.attrs, attr)) throw new Error(`No such attribute: ${id}`);
        try {
          return { element, attr, value: applyTake(src, i.take, target, fpsOf(tree)) };
        } catch (error) {
          throw new Error(`${id}: ${(error as Error).message}`);
        }
      });
    });
    const result = await compileTsx(dir, edit.path, edit.text);
    const problem = result.diagnostics.find((d) => d.severity === 'error');
    if (problem || !result.composition) throw new Error(problem?.message ?? 'The composition does not compile');
    return edit.write();
  },
});
