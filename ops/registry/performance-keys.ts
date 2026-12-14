import { findElement } from '../../core/tsx-attr.ts';
import { windowOf } from '../../core/tsx-time.ts';
import { compileTsx } from '../tsx-compile.ts';
import { prepareTsxAttrs } from '../tsx-nodes.ts';
import { applyTake, MAX_POINTS, performanceKeys, type PerformanceInput } from '../../core/performance-keys.ts';
import type { Operation } from '../operation.ts';

const ms = { type: 'number', minimum: 0 };
const unit = { type: 'number', minimum: 0, maximum: 1 };

const mapping = {
  channel: {
    type: 'string',
    enum: ['x', 'y', 'pressure', 'pressed', 'cc'],
    description: 'Choose one recorded value. pressed switches on down and off on up.',
  },
  low: { type: 'number', description: 'Output at zero or release for pressed and pressure. Default 0.' },
  high: { type: 'number', description: 'Output at one, a press for pressed, or MIDI value 127. Default 1. Can be less than low.' },
  glideMs: {
    ...ms,
    description: 'Maximum time spent moving into a pointer sample after a pause, in ms. Default 100. Zero makes steps. Pressed and MIDI always use steps.',
  },
};
const take = {
  type: 'object',
  required: ['from', 'to', 'points'],
  additionalProperties: false,
  properties: {
    from: { ...ms, description: 'Start in milliseconds from the element start.' },
    to: { ...ms, description: 'End in milliseconds from the element start.' },
    points: {
      type: 'array',
      minItems: 1,
      maxItems: MAX_POINTS,
      description:
        'Ordered points starting at from. Use down, move, up with normalized x, y and optional pressure, or cc with a single MIDI controller’s 7-bit value.',
      items: {
        oneOf: [
          {
            type: 'object',
            required: ['ms', 'kind', 'x', 'y'],
            additionalProperties: false,
            properties: { ms, kind: { type: 'string', enum: ['down', 'move', 'up'] }, x: unit, y: unit, pressure: unit },
          },
          {
            type: 'object',
            required: ['ms', 'kind', 'value'],
            additionalProperties: false,
            properties: { ms, kind: { type: 'string', enum: ['cc'] }, value: { type: 'integer', minimum: 0, maximum: 127 } },
          },
        ],
      },
    },
  },
};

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

type Target = Omit<PerformanceInput, 'takes'> & { element: string; attr: string };

export const APPLY_TAKE: Operation = {
  name: 'apply_take',
  fr: 'FR1.1',
  mutates: true,
  description:
    'Replace only [from, to) of existing numeric attributes in one TSX composition with one recording. Map each target separately. Times are milliseconds on each element’s clock. Returns the edited file like set_tsx_attrs. One undo restores all targets. Keep the original take to remap it.',
  input: {
    type: 'object',
    required: ['path', 'take', 'targets'],
    properties: {
      path: { type: 'string', description: 'compositions/<name>.tsx' },
      take: { ...take, description: 'One recorded stretch, with points starting at from. A move to the exclusive end sets the approach only.' },
      targets: {
        type: 'array',
        minItems: 1,
        description: 'Each attribute once. Use the same take for all targets.',
        items: {
          type: 'object',
          required: ['element', 'attr', 'channel'],
          additionalProperties: false,
          properties: {
            element: { type: 'string', description: 'The element id or its path of ids joined with /.' },
            attr: { type: 'string', description: 'An existing numeric attribute, such as x.' },
            ...mapping,
          },
        },
      },
    },
  },
  positional: ['path'],
  run: async (ctx, i) => {
    const dir = ctx.project.dir;
    const targets = i.targets as Target[];
    if (targets.length * i.take.points.length > MAX_POINTS) throw new Error(`Use at most ${MAX_POINTS} points across all targets`);
    const seen = new Set<string>();
    const edit = prepareTsxAttrs(dir, i.path, (tree) =>
      targets.map((target) => {
        const { element, attr } = target;
        const hit = findElement(tree, element);
        if ('why' in hit) throw new Error(hit.why);
        if (!hit.parent) throw new Error('Choose an element inside the composition');
        const id = hit.path.join('/') + '.' + attr;
        if (seen.has(id)) throw new Error(`Cannot map ${id} twice`);
        seen.add(id);
        const span = windowOf(tree, hit.path);
        if ('why' in span) throw new Error(span.why);
        if (i.take.to / 1000 > span.end - span.start + 1e-9) throw new Error(`The take exceeds the duration of ${element}`);
        const src = hit.el.attrs[attr];
        if (!Object.hasOwn(hit.el.attrs, attr)) throw new Error(`No such attribute: ${id}`);
        try {
          return { element, attr, value: applyTake(src, i.take, target) };
        } catch (error) {
          throw new Error(`${id}: ${(error as Error).message}`);
        }
      }),
    );
    const result = await compileTsx(dir, edit.path, edit.text);
    const problem = result.diagnostics.find((d) => d.severity === 'error');
    if (problem || !result.composition) throw new Error(problem?.message ?? 'The composition does not compile');
    return edit.write();
  },
};
