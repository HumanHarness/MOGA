// The rules about component elements and the components they use (DP3): a tag the project has no component for, a
// prop its schema does not have or a value of the wrong kind, a component whose many params are not grouped by the
// part of the picture they change, and a part moved by keyframing a component's position attrs where it should be an
// element of its own.
import { paramsOf } from './params.ts';
import type { CompiledLayer, ComponentSchema, Components, PropSchema, Severity } from './types.ts';

export type ComponentFinding = { rule: string; message: string; fix: string };

/** How many params a component may have before they must be grouped. */
export const GROUP_AFTER = 6;

export const COMPONENT_RULES: Record<string, { sev: Severity; doc: string }> = {
  'component/unknown': { sev: 'error', doc: 'A component layer names a tag the project has no component for (components/<tag>/).' },
  'component/build': {
    sev: 'error',
    doc: "A project component's source does not build (TypeScript, JSX or an import it cannot find), so its layers draw nothing.",
  },
  'component/prop': { sev: 'error', doc: 'A component prop is not in its schema, or its value has the wrong type or is not an allowed value.' },
  'component/param-groups': {
    sev: 'review',
    doc: `A component with more than ${GROUP_AFTER} params where some have no "x-moga-group": a person cannot tell which part of the picture a param changes. Give each param the group of the visible part it changes (标题, 注释), in the project's language.`,
  },
  'component/moving-part': {
    sev: 'review',
    doc: "A component's position attr (x, y, left, top, offsetX, posX, translate…) is keyframed: a part that moves on its own over time (its own position, scale or rotation) is better as its own element in the composition, with its own keyframes, than as an attr of a component.",
  },
};

/** The params of a component a person tunes that carry no group, when it has more than GROUP_AFTER of them; none
 * otherwise (few enough to read as one list, or all grouped). */
export function ungroupedParams(schema: Pick<ComponentSchema, 'properties'>): string[] {
  const params = paramsOf('component', {}, schema);
  if (params.length <= GROUP_AFTER) return [];
  return params.filter((p) => !p.group).map((p) => p.name);
}

/** The grouping finding for a component's schema, or null: put_component answers it, and lint once per tag used. */
export function paramGroupFinding(tag: string, schema: Pick<ComponentSchema, 'properties'>): ComponentFinding | null {
  const missing = ungroupedParams(schema);
  if (!missing.length) return null;
  const n = paramsOf('component', {}, schema).length;
  return {
    rule: 'component/param-groups',
    message: `<${tag}> has ${n} params and ${missing.length === n ? 'none has an' : `${missing.length} have no`} "x-moga-group": ${missing.join(', ')}`,
    fix: 'Group params by the visible part of the picture they change: give each one "x-moga-group" (标题, 注释, 边框…, in the project\'s language) in schema.json (put_component).',
  };
}

/** The component rules that stop a component from drawing as asked (preview_component refuses on them). */
export const COMPONENT_ERRORS = new Set(Object.keys(COMPONENT_RULES).filter((r) => COMPONENT_RULES[r]!.sev === 'error'));

/** What put_component answers about the schema it wrote: { review: [the grouping finding] }, or nothing. */
export function schemaReview(tag: string, schema?: Pick<ComponentSchema, 'properties'>): { review?: ComponentFinding[] } {
  const g = schema && paramGroupFinding(tag, schema);
  return g ? { review: [g] } : {};
}

// A position or a move of a part, by name: x, y, left, top, offsetX, posX, translateY, shiftX… Not a size (width,
// height, radius), a rotation or a scale: those are a component's own shape, which it may keyframe.
const POSITION = /^(x|y|z|left|top|right|bottom|dx|dy|tx|ty)$|^(offset|pos|position|translate|shift)[XYZ]?$|(Offset|Pos|Position|Translate|Shift)[XYZ]?$/;

/** A component prop that places a part: a position by its name, or a number in px whose name ends in X or Y. */
export const isPositionAttr = (name: string, s?: PropSchema): boolean => POSITION.test(name) || (s?.['x-moga-unit'] === 'px' && /[a-z][XY]$/.test(name));

// Every prop a component layer sets: attrs{}, "attr:<name>" props, and keyframes on "attr:<name>".
function componentProps(l: CompiledLayer): [string, unknown, string][] {
  const out: [string, unknown, string][] = [];
  for (const [k, v] of Object.entries((l.props.attrs as Record<string, unknown>) || {})) out.push([k, v, `attrs.${k}`]);
  for (const [k, v] of Object.entries(l.props)) if (k.startsWith('attr:')) out.push([k.slice(5), v, k]);
  l.anim.forEach((seg, j) => {
    if (!seg.prop.startsWith('attr:')) return;
    for (const v of [seg.from, seg.to]) if (v !== undefined) out.push([seg.prop.slice(5), v, `anim[${j}].${seg.prop}`]);
  });
  return out;
}

function badValue(v: unknown, s: PropSchema): string | null {
  if (s.type === 'number' && !(typeof v === 'number' || (typeof v === 'string' && v.trim() !== '' && !isNaN(Number(v))))) return 'is not a number';
  if (s.type === 'boolean' && typeof v !== 'boolean' && v !== 'true' && v !== 'false') return 'is not true or false';
  if (s.type === 'array' && !Array.isArray(v) && typeof v !== 'string') return 'is not a list';
  if (s.enum && !s.enum.includes(String(v))) return `is not one of ${s.enum.join(', ')}`;
  return null;
}

/** The M3 Expressive elements MOGA shipped until they became packages (packages/m3e, on MOGA Hub as @m3e/<name>): a project made before then names
 * them with no components/ of its own, and MOGA draws none of them. */
const FORMER_KIT = new Set(['m3e-shape', 'm3e-button', 'm3e-icon-button', 'm3e-chip', 'm3e-list', 'm3e-text-field', 'm3e-loading-indicator']);

/** What is wrong with a component element: its tag, its props, a moving part; and its component's grouping, unless
 * its tag is in said (said already, or a package's), which it then joins. */
export function componentIssues(l: CompiledLayer, components: Components, said: Set<string>): ComponentFinding[] {
  const tag = String(l.props.tag || '');
  const schema = components[tag];
  if (!schema)
    return [
      {
        rule: 'component/unknown',
        message: `<${tag}> is not one of the project's components`,
        fix: FORMER_KIT.has(tag)
          ? `<${tag}> was one of the M3 Expressive elements MOGA shipped; it ships none now, and this project is older than that. Bring it back from MOGA Hub: hub_import @m3e/${tag.slice(4)} (or import_item from a project that has it).`
          : `Use one of ${Object.keys(components).slice(0, 6).join(', ')}… (list_components).`,
      },
    ];
  const out: ComponentFinding[] = [];
  for (const [name, v, where] of componentProps(l)) {
    const s = schema.properties[name];
    if (!s)
      out.push({ rule: 'component/prop', message: `${where}: <${tag}> has no prop "${name}"`, fix: `Props: ${Object.keys(schema.properties).join(', ')}.` });
    else {
      const why = badValue(v, s);
      if (why)
        out.push({
          rule: 'component/prop',
          message: `${where}: ${JSON.stringify(v)} ${why}`,
          fix: s.description ? `${name}: ${s.description}.` : `Check ${name} in list_components.`,
        });
    }
  }
  const moving = [
    ...new Set(l.anim.filter((g) => g.prop.startsWith('attr:') && isPositionAttr(g.prop.slice(5), schema.properties[g.prop.slice(5)])).map((g) => g.prop)),
  ];
  if (moving.length)
    out.push({
      rule: 'component/moving-part',
      message: `<${tag}> moves a part by keyframing ${moving.join(', ')}: a part that moves on its own reads better as its own element`,
      fix: 'Make the moving part a separate element in the composition with its own x, y, scale and rotate keyframes (on the component with "on" if it rides along), and leave the component its own shape and size.',
    });
  if (!said.has(tag)) {
    said.add(tag);
    const g = paramGroupFinding(tag, schema);
    if (g) out.push(g);
  }
  return out;
}
