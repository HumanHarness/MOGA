// A code element's own values, declared for a person to tune (add_code's params): the schema an agent fills, and the
// props it sets from what add_code is given.

/** A code element's values declared for a person to tune: by the name its page reads (MOGA_CODE.params.<name>). */
export const CODE_PARAMS = {
  type: 'object',
  description:
    'The values the page reads, declared by name: what a person tunes them with in the Studio. Each: type (number, color, boolean, text or choice), label (the name a person sees, in their language, e.g. "镜头角度"), and for a number min, max, step and unit (°, px, s, %), for a choice its options; default is the value it starts at (set as the "param:<name>" prop). E.g. { "angle": { "type": "number", "label": "镜头角度", "min": 0, "max": 360, "unit": "°", "default": 30 } }',
  additionalProperties: {
    type: 'object',
    properties: {
      type: { enum: ['number', 'color', 'boolean', 'text', 'choice'] },
      label: { type: 'string' },
      min: { type: 'number' },
      max: { type: 'number' },
      step: { type: 'number', exclusiveMinimum: 0 },
      unit: { type: 'string' },
      options: { type: 'array', items: { type: 'string' } },
      default: {},
    },
    required: ['type'],
  },
} as const;

/** The props add_code sets beside the page and its box: start, seed, radius, the params declared and each one's default
 * as a "param:<name>" prop a keyframe can move, and how the page is driven when it is not picked for it. */
export function codeProps(i: Record<string, any>): Record<string, unknown> {
  const props: Record<string, unknown> = {};
  for (const k of ['start', 'seed', 'radius', 'params']) if (i[k] !== undefined) props[k] = i[k];
  for (const [name, d] of Object.entries((i.params ?? {}) as Record<string, { default?: unknown }>))
    if (d.default !== undefined) props[`param:${name}`] = d.default;
  if (i.drive && i.drive !== 'auto') props.drive = i.drive;
  return props;
}
