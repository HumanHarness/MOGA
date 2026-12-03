// How a component's source becomes the one module the stage loads (FR1.3), on its own so the Hub's edge service builds
// a package's components exactly as MOGA does: the same esbuild options, from files held in memory. No disk, no project.
import type { BuildOptions } from 'esbuild';
import type { ComponentSchema, Doc, StageComponent } from '../core/types.ts';

/** A plain module: a component.js that imports nothing, which the stage loads as it is (in the web version too). */
export const plain = (name: string, code: string) =>
  name === 'component.js' && !/^\s*(import|export\s+\*|export\s+\{[^}]*\}\s+from)\b|\bimport\s*\(/m.test(code);

// JSX in a component makes real DOM elements (SVG ones inside <svg>), unless the file asks for another runtime
// (/** @jsxImportSource react */ with /** @jsxRuntime automatic */, from the project's node_modules).
export const JSX_DOM = `const __mogaSvg = new Set(['svg','g','path','circle','ellipse','line','polyline','polygon','rect','text','tspan','textPath','defs','use','symbol','marker','pattern','mask','clipPath','linearGradient','radialGradient','stop','filter','feGaussianBlur','feOffset','feBlend','feColorMatrix','feComposite','feMerge','feMergeNode','feFlood','feMorphology','feTurbulence','feDisplacementMap','image','foreignObject']);
function __mogaAppend(e, c) { if (c == null || c === false || c === true) return; if (Array.isArray(c)) c.forEach((x) => __mogaAppend(e, x)); else e.append(c instanceof Node ? c : String(c)); }
function __mogaFragment(p, ...children) { const f = document.createDocumentFragment(); __mogaAppend(f, children); return f; }
function __mogaH(tag, props, ...children) {
  if (typeof tag === 'function') return tag({ ...props, children });
  const e = __mogaSvg.has(tag) ? document.createElementNS('http://www.w3.org/2000/svg', tag) : document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (k === 'ref' && typeof v === 'function') v(e);
    else if (k === 'style' && v && typeof v === 'object') for (const [sk, sv] of Object.entries(v)) sk.startsWith('--') ? e.style.setProperty(sk, String(sv)) : (e.style[sk] = sv);
    else if (k === 'className') e.setAttribute('class', v);
    else if (v === true) e.setAttribute(k, '');
    else if (v != null && v !== false) e.setAttribute(k, String(v));
  }
  __mogaAppend(e, children);
  return e;
}
`;

/** The options every component build shares: one ES module for the browser, JSX as DOM elements. */
export const BUILD = {
  bundle: true,
  write: false,
  format: 'esm',
  platform: 'browser',
  target: 'es2022',
  jsxFactory: '__mogaH',
  jsxFragment: '__mogaFragment',
  banner: { js: JSX_DOM },
  legalComments: 'none',
  charset: 'utf8',
  logLevel: 'silent',
} satisfies BuildOptions;

/** What a build needs of esbuild: the npm package's build, or esbuild-wasm's (the Hub's edge service). */
export type Builder = { build(o: BuildOptions): Promise<{ outputFiles?: { text: string }[] }> };

const LOADERS: Record<string, 'ts' | 'tsx' | 'js' | 'jsx' | 'json' | 'css' | 'text'> = {
  ts: 'ts',
  tsx: 'tsx',
  js: 'js',
  mjs: 'js',
  jsx: 'jsx',
  json: 'json',
  css: 'text',
};

/**
 * A component's module from its folder's files, held in memory (path in the folder → text): a plain component.js as
 * it is, anything else bundled as MOGA bundles it. An import of anything outside the folder fails, as it does when a
 * package is packed (it must build on its own).
 */
export async function buildComponent(es: Builder, files: Record<string, string>): Promise<string> {
  const source = (['component.tsx', 'component.ts', 'component.jsx', 'component.js'] as const).find((n) => n in files);
  if (!source) throw new Error('no component.tsx, .ts, .jsx or .js');
  if (plain(source, files[source])) return files[source];
  const out = await es.build({
    ...BUILD,
    entryPoints: ['/' + source],
    plugins: [
      {
        name: 'moga-folder',
        setup(b) {
          b.onResolve({ filter: /.*/ }, (a) => {
            if (!a.path.startsWith('.') && !a.path.startsWith('/')) return { errors: [{ text: `${a.path}: a package builds from its own files only` }] };
            const p = new URL(a.path, 'file://' + (a.importer || '/')).pathname;
            const hit = [p, ...['.ts', '.tsx', '.js', '.jsx', '.mjs', '/index.ts', '/index.js'].map((x) => p + x)].find((x) => x.slice(1) in files);
            return hit ? { path: hit, namespace: 'moga-folder' } : { errors: [{ text: `${a.path}: not in the component's folder` }] };
          });
          b.onLoad({ filter: /.*/, namespace: 'moga-folder' }, (a) => ({
            contents: files[a.path.slice(1)],
            loader: LOADERS[/\.([^.]+)$/.exec(a.path)?.[1] ?? ''] ?? 'text',
            resolveDir: a.path.slice(0, a.path.lastIndexOf('/')) || '/',
          }));
        },
      },
    ],
  });
  return out.outputFiles![0].text;
}

/** A component as the stage takes it in doc.components: its module, a version of it and its props' types and defaults. */
export function stageComponent(code: string, schema: ComponentSchema, version: string): StageComponent {
  return {
    code,
    v: version,
    props: Object.fromEntries(
      Object.entries(schema.properties).map(([k, p]) => [k, { type: p.type, ...(p.default !== undefined ? { default: p.default } : {}) }]),
    ),
  };
}

/**
 * A component shown on its own (preview_component, the Hub's live preview): one element in the middle of a 1280×720
 * frame for `dur` seconds, its props set, and by default every animatable number running from its minimum to its
 * maximum (else 0 to 1) over the first 80% of the time.
 */
export function previewDoc(
  tag: string,
  schema: ComponentSchema,
  o: { dur?: number; w?: number; h?: number; attrs?: Record<string, unknown>; anim?: unknown[]; animate?: boolean } = {},
): Doc {
  const dur = o.dur ?? 2;
  const anim =
    o.anim ??
    (o.animate === false
      ? []
      : Object.entries(schema.properties)
          .filter(([k, p]) => p['x-m3e-animatable'] && o.attrs?.[k] === undefined)
          .map(([k, p]) => ({
            prop: `attr:${k}`,
            at: 0,
            dur: dur * 0.8,
            from: p.minimum ?? 0,
            to: p.maximum ?? (typeof p.default === 'number' && p.default !== (p.minimum ?? 0) ? p.default : 1),
            ease: { curve: 'outCubic', dur: dur * 0.8 },
          })));
  return {
    version: 2,
    meta: { title: tag, width: 1280, height: 720, fps: 30, background: '{md.sys.color.surface}', duration: dur },
    elements: [{ id: tag, type: 'component', props: { tag, x: 640, y: 360, w: o.w ?? 480, h: o.h ?? 480, attrs: o.attrs ?? {} }, anim }],
  } as Doc;
}
