// A project's own components (FR1.3): custom elements an agent writes for this project, beside the m3e-kit ones.
//   components/<tag>/component.js   an ES module whose default export is a class extending HTMLElement, with
//                                   renderAt(t, props, ctx): draw time t (layer seconds) from props, deterministically
//   components/<tag>/schema.json    { title, description, properties }: the props, as JSON Schema in m3e-kit's form
//                                   (x-m3e-animatable: may be keyframed as "attr:<prop>"; x-m3e-text: words to translate)
// A layer uses one as it uses a kit component: "type": "component", props.tag = <tag>. list_components lists both,
// lint checks props against either schema, and the stage loads the module from the stage doc (doc.components), so a
// render, a pinned export and the browser trial all draw the same code.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { stripTypeScriptTypes } from 'node:module';
import type { ComponentSchema, Components, Doc, PropSchema, StageComponent } from '../core/types.ts';

/** A custom element name: lowercase, at least one hyphen; m3e- belongs to the kit. */
export const TAG = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)+$/;
const RESERVED = /^(m3e-|moga-|annotation-xml$|color-profile$|font-face|missing-glyph$)/;
const TYPES = new Set(['number', 'string', 'boolean', 'array']);

export const componentsDir = (projectDir: string) => path.join(projectDir, 'components');
export const componentFiles = (projectDir: string, tag: string) => {
  checkTag(tag);
  const dir = path.join(componentsDir(projectDir), tag);
  return { dir, code: path.join(dir, 'component.js'), schema: path.join(dir, 'schema.json') };
};

/** A component's files, as a project-relative path an agent opens. */
export const componentPaths = (tag: string) => [`components/${tag}/component.js`, `components/${tag}/schema.json`];

export function checkTag(tag: string): void {
  if (!TAG.test(tag || '')) throw new Error(`invalid component name "${tag}": lowercase letters and digits with at least one hyphen, e.g. price-ticker`);
  if (RESERVED.test(tag)) throw new Error(`"${tag}" is reserved (m3e- names are the kit's)`);
}

/** A props schema made whole and checked: every prop has a known type; a keyframed prop is a number. */
export function checkSchema(tag: string, raw: unknown): ComponentSchema {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error(`${tag}: schema.json must be an object with "properties"`);
  const s = raw as Partial<ComponentSchema> & Record<string, unknown>;
  const props = s.properties;
  if (!props || typeof props !== 'object' || Array.isArray(props)) throw new Error(`${tag}: schema.json has no "properties" object`);
  for (const [name, p] of Object.entries(props) as [string, PropSchema][]) {
    if (!/^[a-z][A-Za-z0-9-]*$/.test(name)) throw new Error(`${tag}: prop "${name}" must start with a lowercase letter (letters, digits, -)`);
    if (!p || typeof p !== 'object') throw new Error(`${tag}: prop "${name}" must be a schema object`);
    if (!TYPES.has(p.type)) throw new Error(`${tag}: prop "${name}" has type ${JSON.stringify(p.type)}; use number, string, boolean or array`);
    if (p['x-m3e-animatable'] && p.type !== 'number') throw new Error(`${tag}: prop "${name}" is animatable, so it must be a number`);
    if (p.enum && (!Array.isArray(p.enum) || !p.enum.every((v) => typeof v === 'string')))
      throw new Error(`${tag}: prop "${name}" enum must be a list of strings`);
  }
  return {
    ...s,
    $id: `project:component/${tag}`,
    title: typeof s.title === 'string' ? s.title : tag,
    description: typeof s.description === 'string' ? s.description : '',
    properties: props,
  } as ComponentSchema;
}

/**
 * The module is checked before it is written: it must parse as an ES module and say renderAt. What it draws is only
 * known on a stage (`still` an asset that uses it; a script error is a runtime/error in lint).
 */
export function checkCode(tag: string, code: string): void {
  if (typeof code !== 'string' || !code.trim()) throw new Error(`${tag}: component.js is empty`);
  // stripTypeScriptTypes parses the module; it is stable in use but still warns that it is experimental
  const emit = process.emitWarning;
  process.emitWarning = (() => {}) as typeof process.emitWarning;
  try {
    stripTypeScriptTypes(code);
  } catch (e) {
    throw new Error(`${tag}: component.js does not parse: ${(e as Error).message.split('\n')[0]}`);
  } finally {
    process.emitWarning = emit;
  }
  if (!/\brenderAt\b/.test(code)) throw new Error(`${tag}: component.js must define renderAt(t, props, ctx) on its element`);
  if (!/export\s+default\b/.test(code)) throw new Error(`${tag}: component.js must "export default" its element class (MOGA defines the tag)`);
}

export type ProjectComponent = { tag: string; schema: ComponentSchema; code: string; v: string };

/** Every component in the project's components/ folder; one that does not load is a problem, not an error. */
export function readProjectComponents(projectDir: string): { components: ProjectComponent[]; problems: { tag: string; error: string }[] } {
  const root = componentsDir(projectDir);
  const components: ProjectComponent[] = [],
    problems: { tag: string; error: string }[] = [];
  if (!fs.existsSync(root)) return { components, problems };
  for (const tag of fs.readdirSync(root).sort()) {
    if (!fs.statSync(path.join(root, tag)).isDirectory()) continue;
    try {
      const f = componentFiles(projectDir, tag);
      if (!fs.existsSync(f.schema)) throw new Error(`${tag}: no schema.json`);
      if (!fs.existsSync(f.code)) throw new Error(`${tag}: no component.js`);
      let raw: unknown;
      try {
        raw = JSON.parse(fs.readFileSync(f.schema, 'utf8'));
      } catch (e) {
        throw new Error(`${tag}: schema.json is not JSON: ${(e as Error).message}`);
      }
      const schema = checkSchema(tag, raw);
      const code = fs.readFileSync(f.code, 'utf8');
      components.push({ tag, schema, code, v: crypto.createHash('sha256').update(code).digest('hex').slice(0, 10) });
    } catch (e) {
      problems.push({ tag, error: (e as Error).message });
    }
  }
  return { components, problems };
}

/** The project's component schemas, by tag, marked as the project's own (list_components, lint, translation). */
export function projectSchemas(projectDir: string): Components {
  return Object.fromEntries(readProjectComponents(projectDir).components.map((c) => [c.tag, { ...c.schema, 'x-moga-source': 'project' as const }]));
}

/** The project components a stage doc uses (any layer, asset or nested composition naming the tag), for doc.components. */
export function stageComponents(projectDir: string, doc: Doc): Record<string, StageComponent> | undefined {
  const all = readProjectComponents(projectDir).components;
  if (!all.length) return;
  const text = JSON.stringify(doc);
  const used = all.filter((c) => text.includes(`"${c.tag}"`));
  if (!used.length) return;
  return Object.fromEntries(
    used.map((c) => [
      c.tag,
      {
        code: c.code,
        v: c.v,
        props: Object.fromEntries(
          Object.entries(c.schema.properties).map(([k, p]) => [k, { type: p.type, ...(p.default !== undefined ? { default: p.default } : {}) }]),
        ),
      },
    ]),
  );
}

/** A new component to start from: a working, deterministic element and its schema (new_component). */
export function scaffold(tag: string, description = ''): { code: string; schema: ComponentSchema } {
  const cls = tag.replace(/(^|-)([a-z0-9])/g, (_, _d, c: string) => c.toUpperCase());
  const code = `// <${tag}>: drawn by MOGA once per frame through renderAt(t, props, ctx).
// Keep it deterministic: the same t and props must always draw the same picture (no Date, timers or
// Math.random; use ctx.seed if you need noise). Colours come in props already resolved from tokens.
export default class ${cls} extends HTMLElement {
  connectedCallback() {
    if (this.shadowRoot) return;
    const root = this.attachShadow({ mode: 'open' });
    root.innerHTML = \`<style>
      :host { display: grid; place-items: center; width: 100%; height: 100%; }
      .label { font: 600 64px/1.1 var(--md-sys-typeface-brand, sans-serif); }
    </style><div class="label"></div>\`;
    this.label = root.querySelector('.label');
  }
  // t: seconds since the layer's scene began; props: the schema's props with defaults filled in
  renderAt(t, props, ctx) {
    if (!this.label) this.connectedCallback();
    this.label.textContent = props.label;
    this.label.style.color = props.color;
    this.label.style.opacity = String(props.progress);
    this.label.style.transform = \`translateY(\${(1 - props.progress) * 40}px)\`;
  }
}
`;
  const schema: ComponentSchema = {
    $id: `project:component/${tag}`,
    title: tag,
    description: description || `The project's own <${tag}>.`,
    properties: {
      label: { type: 'string', description: 'Text it shows', default: 'Hello', 'x-m3e-text': true },
      color: { type: 'string', description: 'Text colour (a colour token)', default: '{md.sys.color.primary}', 'x-m3e-token': 'color' },
      progress: { type: 'number', description: 'How far it has entered, 0 to 1', default: 1, minimum: 0, maximum: 1, 'x-m3e-animatable': true },
    },
  };
  return { code, schema };
}
