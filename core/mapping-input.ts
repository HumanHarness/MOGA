/** The same attribute edit can be proposed in element_params or applied in edit_elements. */
export const mappingInput = {
  type: 'object',
  description:
    'TSX control on this element. Read element_params first. Create with {attr:"yaw",driver:"wind",high:31}, update just {attr:"yaw",high:16}. A driver is an earlier declared Null slider id (its value is read on the composition clock). Keep the driver keys. Pass expected from the parameter to reject stale edits. To detach without losing motion use {attr:"yaw",action:"keys"}.',
  required: ['attr'],
  additionalProperties: false,
  properties: {
    attr: { type: 'string' },
    driver: { type: 'string', description: 'Null element id from drivers' },
    min: { type: 'number' },
    max: { type: 'number' },
    low: { type: 'number', description: 'Output at min' },
    high: { type: 'number', description: 'Output at max' },
    clamp: { type: 'boolean' },
    action: { enum: ['set', 'keys'] },
    expected: { type: ['string', 'null'], description: 'Exact parameter source returned by element_params, null if omitted' },
  },
} as const;

export type MappingInput = {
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
export type Mapping = { element: string; attr: string; min: number; max: number; low: number; high: number; clamp: boolean };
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
  return `{(t) => ${m.low} + (${m.high} - (${m.low})) * ${m.clamp ? 'clamp(' + fraction + ', 0, 1)' : fraction}}`;
}
