// A project's own components (FR1.3): custom elements an agent writes for this project, or imports as a package (M3
// Expressive's own, m3e-button, m3e-shape…, among them).
//   components/<tag>/component.tsx | .ts | .jsx | .js
//                                   the element: an ES module whose default export is a class extending HTMLElement,
//                                   with renderAt(t, props, ctx): draw time t (layer seconds) from props, deterministically.
//                                   A plain component.js with no imports goes to the stage as it is; anything else
//                                   (TypeScript, JSX, imports of its own files or the project's node_modules) is bundled
//                                   into one module by esbuild, JSX making DOM elements unless the file asks for React.
//   components/<tag>/schema.json    { title, description, properties }: the props, as JSON Schema
//                                   (title: the name a person sees in the Studio's params; x-m3e-animatable: may be
//                                   keyframed as "attr:<prop>"; x-m3e-text: words to translate; core/params.ts reads them)
// A layer uses one by its tag: "type": "component", props.tag = <tag>. list_components lists them,
// lint checks props against its schema, and the stage loads the module from the stage doc (doc.components), so a
// render, a pinned export and the browser trial all draw the same code.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { stripTypeScriptTypes } from 'node:module';
import { checkTag, SOURCE_NAMES } from './package-format.ts';
import { BUILD, plain, stageComponent } from './component-build.ts';
import type { ComponentSchema, Components, Doc, PropSchema, StageComponent } from '../core/types.ts';

export { checkTag, TAG } from './package-format.ts';
const TYPES = new Set(['number', 'string', 'boolean', 'array']);
/** The element's source, in the order one is looked for (a folder has one). */
export const SOURCES = SOURCE_NAMES;
export type SourceName = (typeof SOURCES)[number];

export const componentsDir = (projectDir: string) => path.join(projectDir, 'components');
export const componentFiles = (projectDir: string, tag: string) => {
  checkTag(tag);
  const dir = path.join(componentsDir(projectDir), tag);
  const name = SOURCES.find((n) => fs.existsSync(path.join(dir, n)));
  return { dir, source: name ? path.join(dir, name) : undefined, name, schema: path.join(dir, 'schema.json') };
};

/** A component's files, as project-relative paths an agent opens: its source, then its schema. */
export const componentPaths = (projectDir: string, tag: string) => [
  `components/${tag}/${componentFiles(projectDir, tag).name ?? 'component.js'}`,
  `components/${tag}/schema.json`,
];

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
    if (p['x-moga-group'] !== undefined && typeof p['x-moga-group'] !== 'string')
      throw new Error(`${tag}: prop "${name}" x-moga-group must be a string: the part of the picture it changes`);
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
 * The source is checked before it is kept: it must say renderAt and export its element by default, and it must build
 * (a plain module parse; anything else bundle). What it draws is only known on a stage (preview_component; a script
 * error is a runtime/error in lint).
 */
export function checkSource(tag: string, name: SourceName, code: string): void {
  if (typeof code !== 'string' || !code.trim()) throw new Error(`${tag}: ${name} is empty`);
  if (!/\brenderAt\b/.test(code)) throw new Error(`${tag}: ${name} must define renderAt(t, props, ctx) on its element`);
  if (!/export\s+default\b/.test(code)) throw new Error(`${tag}: ${name} must "export default" its element class (MOGA defines the tag)`);
  if (!plain(name, code)) return;
  // stripTypeScriptTypes parses the module; it is stable in use but still warns that it is experimental
  const emit = process.emitWarning;
  process.emitWarning = (() => {}) as typeof process.emitWarning;
  try {
    stripTypeScriptTypes(code);
  } catch (e) {
    throw new Error(`${tag}: ${name} does not parse: ${syntaxAt(name, code) ?? (e as Error).message.split('\n')[0]}`);
  } finally {
    process.emitWarning = emit;
  }
}

/** Where a source fails to parse, as `file:line:column message`: Node's parser names no place, esbuild does (the web
 * version has no esbuild and says only what is wrong). */
function syntaxAt(name: SourceName, code: string): string | undefined {
  let es: Esbuild;
  try {
    es = loadEsbuild();
  } catch {
    return undefined;
  }
  try {
    es.transformSync(code, { loader: name.endsWith('x') ? 'tsx' : name.endsWith('.ts') ? 'ts' : 'js', format: 'esm' });
  } catch (e) {
    const first = (e as { errors?: { text: string; location?: { line: number; column: number; lineText?: string } | null }[] }).errors?.[0];
    const l = first?.location;
    if (l) return `${name}:${l.line}:${l.column + 1} ${first.text}${l.lineText ? ` (${l.lineText.trim()})` : ''}`;
  }
  return undefined;
}

// esbuild, loaded only when a component needs bundling (not in the web version, which has no native programs)
type Esbuild = typeof import('esbuild');
let esbuild: Esbuild | undefined;
function loadEsbuild(): Esbuild {
  if (esbuild) return esbuild;
  const mod = (
    globalThis as { process?: { getBuiltinModule?: (m: string) => { createRequire?: (u: string) => (id: string) => unknown } } }
  ).process?.getBuiltinModule?.('node:module');
  const require = mod?.createRequire?.(import.meta.url);
  if (!require)
    throw new Error(
      'a component in TypeScript, JSX or with imports needs the MOGA desktop app or `npx moga-studio`; the web version reads a plain component.js',
    );
  return (esbuild = require('esbuild') as Esbuild);
}
/** Whether this MOGA bundles components itself: not the web version, which draws them from builds made elsewhere. */
export function canBundle(): boolean {
  try {
    loadEsbuild();
    return true;
  } catch {
    return false;
  }
}

/** Every file a component's build may read, with its size and time: when none changed, the last bundle still holds. */
function folderKey(dir: string): string {
  const h = crypto.createHash('sha256');
  const walk = (d: string) => {
    for (const n of fs.readdirSync(d).sort()) {
      if (n === 'node_modules' || n.startsWith('.')) continue;
      const f = path.join(d, n);
      const st = fs.statSync(f);
      if (st.isDirectory()) walk(f);
      else h.update(`${path.relative(dir, f)}:${st.size}:${st.mtimeMs}\n`);
    }
  };
  walk(dir);
  return h.digest('hex');
}
const bundles = new Map<string, { key: string; code: string }>();

/**
 * Every file of a component's folder and its text, as one hash: what a build made elsewhere was made from. The web
 * version cannot bundle (no esbuild), so the components it ships are built with it (web/vite.config.ts) and found by this.
 */
export function contentKey(dir: string): string {
  const h = crypto.createHash('sha256');
  const walk = (d: string) => {
    for (const n of (fs.readdirSync(d) as string[]).sort()) {
      if (n === 'node_modules' || n.startsWith('.')) continue;
      const f = path.join(d, n);
      if (fs.statSync(f).isDirectory()) walk(f);
      else
        h.update(`${path.relative(dir, f)}\n`)
          .update(fs.readFileSync(f))
          .update('\n');
    }
  };
  walk(dir);
  return h.digest('hex');
}
/**
 * contentKey of a folder that is not on disk: its files by path ("/" between folders), hashed in the order contentKey
 * walks them (each folder's names sorted, a folder's files before the next name). A build made elsewhere for these
 * files (the Hub's live preview) is kept under it, so the web version finds it once they are written.
 */
export function contentKeyOf(files: Record<string, Uint8Array>): string {
  const h = crypto.createHash('sha256');
  const order = (a: string, b: string) => {
    const x = a.split('/'),
      y = b.split('/');
    for (let i = 0; i < Math.min(x.length, y.length); i++) if (x[i] !== y[i]) return x[i]! < y[i]! ? -1 : 1;
    return x.length - y.length;
  };
  for (const rel of Object.keys(files)
    .filter((r) => !r.split('/').some((n) => n === 'node_modules' || n.startsWith('.')))
    .sort(order))
    h.update(`${rel}\n`).update(files[rel]!).update('\n');
  return h.digest('hex');
}
const prebuilt = new Map<string, string>();
/** The folder in a component's own where builds made elsewhere are kept, as <contentKey>.js (a dot folder: no part of
 * the component, its package or its key). */
export const BUILT = '.build';
/** Builds made elsewhere, by the contentKey of the folder they were made from: used where esbuild is not. */
export function addPrebuilt(builds: Record<string, string>): void {
  for (const [k, code] of Object.entries(builds)) prebuilt.set(k, code);
}

/** The module the stage loads for a component: its plain component.js, or its source bundled into one ES module. */
export function moduleCode(projectDir: string, tag: string): string {
  const f = componentFiles(projectDir, tag);
  if (!f.source || !f.name) throw new Error(`${tag}: no ${SOURCES.join(', ')}`);
  const text = fs.readFileSync(f.source, 'utf8');
  if (plain(f.name, text)) return text;
  const key = folderKey(f.dir);
  const hit = bundles.get(f.dir);
  if (hit?.key === key) return hit.code;
  let es: Esbuild;
  try {
    es = loadEsbuild();
  } catch (e) {
    const k = contentKey(f.dir);
    const made = prebuilt.get(k);
    if (made) return made;
    // a build kept with the component when it came from the Hub (openPackage)
    const kept = path.join(f.dir, BUILT, `${k}.js`);
    if (fs.existsSync(kept)) return fs.readFileSync(kept, 'utf8');
    throw e;
  }
  let out;
  try {
    out = es.buildSync({
      ...BUILD,
      entryPoints: [f.source],
      absWorkingDir: projectDir,
      nodePaths: [path.join(projectDir, 'node_modules')],
    });
  } catch (e) {
    const errors = (e as { errors?: { text: string; location?: { file: string; line: number; column: number } | null }[] }).errors;
    const first = errors?.[0];
    if (!first) throw e;
    const where = first.location
      ? `${path.relative(projectDir, path.resolve(projectDir, first.location.file))}:${first.location.line}:${first.location.column + 1} `
      : '';
    throw new Error(`${tag}: does not build: ${where}${first.text}${errors.length > 1 ? ` (and ${errors.length - 1} more)` : ''}`);
  }
  const code = out.outputFiles[0].text;
  bundles.set(f.dir, { key, code });
  return code;
}

export type ProjectComponent = { tag: string; schema: ComponentSchema; file: SourceName };

/** Every component in the project's components/ folder, by its schema; one that does not load is a problem, not an error. */
export function readProjectComponents(projectDir: string): { components: ProjectComponent[]; problems: { tag: string; error: string }[] } {
  const root = componentsDir(projectDir);
  const components: ProjectComponent[] = [],
    problems: { tag: string; error: string }[] = [];
  if (!fs.existsSync(root)) return { components, problems };
  for (const tag of fs.readdirSync(root).sort()) {
    // a folder left empty (its component undone, or deleted by hand) is no component
    if (!fs.statSync(path.join(root, tag)).isDirectory() || !fs.readdirSync(path.join(root, tag)).length) continue;
    try {
      const f = componentFiles(projectDir, tag);
      if (!fs.existsSync(f.schema)) throw new Error(`${tag}: no schema.json`);
      if (!f.name) throw new Error(`${tag}: no ${SOURCES.join(', ')}`);
      let raw: unknown;
      try {
        raw = JSON.parse(fs.readFileSync(f.schema, 'utf8'));
      } catch (e) {
        throw new Error(`${tag}: schema.json is not JSON: ${(e as Error).message}`);
      }
      components.push({ tag, schema: checkSchema(tag, raw), file: f.name });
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

/**
 * The project components a stage doc uses (any layer, asset or nested composition naming the tag), for
 * doc.components: each one's module (bundled once per change), a version of it and its props' types and defaults.
 * One that does not build is left out, so its layers draw nothing and lint reports it (component/build).
 */
export function stageComponents(projectDir: string, doc: Doc): Record<string, StageComponent> | undefined {
  const all = readProjectComponents(projectDir).components;
  if (!all.length) return;
  const text = JSON.stringify(doc);
  const out: Record<string, StageComponent> = {};
  for (const c of all) {
    if (!text.includes(`"${c.tag}"`)) continue;
    let code: string;
    try {
      code = moduleCode(projectDir, c.tag);
    } catch {
      continue;
    }
    out[c.tag] = stageComponent(code, c.schema, crypto.createHash('sha256').update(code).digest('hex').slice(0, 10));
  }
  return Object.keys(out).length ? out : undefined;
}

/** Why a project component does not build, if it does not (lint component/build). */
export function buildError(projectDir: string, tag: string): string | null {
  try {
    moduleCode(projectDir, tag);
    return null;
  } catch (e) {
    return (e as Error).message;
  }
}

/**
 * Writes a component's source and/or schema, checked first: the source must build. A source in another language
 * than the one there replaces it (a folder keeps one). Anything that fails leaves the folder as it was.
 */
/** Writes a component's source and/or schema, checked first; one that does not build leaves it as it was. `check` does
 * every check, the build included, and then leaves it as it was anyway. */
export function writeComponent(projectDir: string, tag: string, w: { name?: SourceName; code?: string; schema?: unknown; check?: boolean }): void {
  const f = componentFiles(projectDir, tag);
  if (w.code === undefined && w.schema === undefined) throw new Error('give code, schema or both');
  if (!fs.existsSync(f.dir) && (w.code === undefined || w.schema === undefined))
    throw new Error(`component "${tag}" does not exist: give both code and schema, or start it with new_component`);
  if (w.schema !== undefined) checkSchema(tag, w.schema);
  const name = w.name ?? f.name ?? 'component.js';
  if (w.code !== undefined) checkSource(tag, name, w.code);
  // what is there now, to put back if the new source does not build
  const before = new Map<string, string | null>();
  const keep = (file: string) => before.set(file, fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null);
  fs.mkdirSync(f.dir, { recursive: true });
  try {
    if (w.schema !== undefined) {
      keep(f.schema);
      fs.writeFileSync(f.schema, JSON.stringify(w.schema, null, 2) + '\n');
    }
    if (w.code !== undefined) {
      for (const n of SOURCES) keep(path.join(f.dir, n));
      for (const n of SOURCES) if (n !== name) fs.rmSync(path.join(f.dir, n), { force: true });
      fs.writeFileSync(path.join(f.dir, name), w.code.endsWith('\n') ? w.code : w.code + '\n');
      moduleCode(projectDir, tag);
    }
  } catch (e) {
    putBack();
    throw e;
  }
  if (w.check) putBack();
  function putBack() {
    for (const [file, text] of before) {
      if (text === null) fs.rmSync(file, { force: true });
      else fs.writeFileSync(file, text);
    }
    if (!fs.readdirSync(f.dir).length) fs.rmSync(f.dir, { recursive: true });
  }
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
      label: { type: 'string', title: 'Label', description: 'Text it shows', default: 'Hello', 'x-m3e-text': true },
      color: { type: 'string', title: 'Colour', description: 'Text colour (a colour token)', default: '{md.sys.color.primary}', 'x-m3e-token': 'color' },
      progress: {
        type: 'number',
        title: 'Progress',
        description: 'How far it has entered, 0 to 1',
        default: 1,
        minimum: 0,
        maximum: 1,
        multipleOf: 0.01,
        'x-m3e-animatable': true,
      },
    },
  };
  return { code, schema };
}
