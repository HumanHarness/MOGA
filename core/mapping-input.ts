/** The same attribute edit can be proposed in element_params or applied in edit_elements. */
export const mappingInput = {
  type: 'object',
  description:
    'TSX control on this element. Read element_params first. Create with {attr:"yaw",driver:"wind",high:31}, update just {attr:"yaw",high:16}. For a declared Null slider use driver alone. For another earlier numeric input use driver and driverAttr from drivers. Curve is linear, quad, smooth, step or [x1,y1,x2,y2]. Nonlinear mappings clamp progress. Keep the driver keys. Pass expected from the parameter to reject stale edits. To detach without losing motion use {attr:"yaw",action:"keys"}.',
  required: ['attr'],
  additionalProperties: false,
  properties: {
    attr: { type: 'string' },
    driver: { type: 'string', description: 'Source element id from drivers' },
    driverAttr: { type: 'string', description: 'Source numeric attribute. Defaults to value when selecting a driver.' },
    curve: {
      anyOf: [{ enum: ['linear', 'quad', 'smooth', 'step'] }, { type: 'array', minItems: 4, maxItems: 4, items: { type: 'number', minimum: 0, maximum: 1 } }],
    },
    min: { type: 'number' },
    max: { type: 'number' },
    low: { type: 'number', description: 'Output at min' },
    high: { type: 'number', description: 'Output at max' },
    clamp: { type: 'boolean' },
    action: { enum: ['set', 'keys'] },
    expected: { type: ['string', 'null'], description: 'Exact parameter source returned by element_params, null if omitted' },
  },
} as const;

export type MappingCurve = 'linear' | 'quad' | 'smooth' | 'step' | [number, number, number, number];
export type MappingInput = {
  driverAttr?: string;
  curve?: MappingCurve | number[];
  attr: string;
  driver?: string;
  min?: number;
  max?: number;
  low?: number;
  high?: number;
  clamp?: boolean;
  action?: 'set' | 'keys';
  expected?: string | null;
};
export type Mapping = { element: string; attr: string; min: number; max: number; low: number; high: number; clamp: boolean; curve?: MappingCurve };
export type Driver = Pick<Mapping, 'element' | 'attr' | 'min' | 'max'>;
export type MappingPlan = { element: string; attr: string; expected: string | null; value: string; before: Mapping | null; after: Mapping | null };
const id = /^[\w-]+$/;
export function mapSource(m: Mapping) {
  if (
    typeof m.element !== 'string' ||
    typeof m.attr !== 'string' ||
    typeof m.clamp !== 'boolean' ||
    !id.test(m.element) ||
    !id.test(m.attr) ||
    ![m.min, m.max, m.low, m.high].every(Number.isFinite) ||
    m.min >= m.max
  )
    throw Error('Invalid range');
  const read = `prop('${m.element}', '${m.attr}')`;
  const fraction = `((${read} - (${m.min})) / (${m.max} - (${m.min})))`;
  const u = m.clamp ? 'clamp(' + fraction + ', 0, 1)' : fraction;
  const c = m.curve ?? 'linear';
  if (c !== 'linear' && !m.clamp) throw Error('Nonlinear mappings need clamped input');
  let progress = u;
  if (Array.isArray(c)) {
    if (c.length !== 4 || !c.every((x) => Number.isFinite(x) && x >= 0 && x <= 1)) throw Error('Expected four control coordinates in 0..1');
    progress = 'ease([' + c.join(', ') + '], ' + u + ')';
  } else if (c === 'step') progress = '(' + u + ' >= 0.5 ? 1 : 0)';
  else if (c === 'smooth' || c === 'quad') progress = "ease('" + (c === 'smooth' ? 'smooth' : 'inQuad') + "', " + u + ')';
  else if (c !== 'linear') throw Error('Unknown mapping curve');
  return `{(t) => ${m.low} + (${m.high} - (${m.low})) * ${progress}}`;
}
