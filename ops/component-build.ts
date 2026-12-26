// How a component's source becomes the one module the stage loads (FR1.3), on its own so the Hub's edge service builds
// a package's components exactly as MOGA does: the same esbuild options, from files held in memory. No disk, no project.
import type { BuildOptions } from 'esbuild';
import type { ComponentSchema, Doc, PreviewHint, StageComponent } from '../core/types.ts';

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
export type Builder = {
  build(o: BuildOptions): Promise<{ outputFiles?: { text: string }[] }>;
};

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
            if (!a.path.startsWith('.') && !a.path.startsWith('/'))
              return {
                errors: [
                  {
                    text: `${a.path}: a package builds from its own files only`,
                  },
                ],
              };
            const p = new URL(a.path, 'file://' + (a.importer || '/')).pathname;
            const hit = [p, ...['.ts', '.tsx', '.js', '.jsx', '.mjs', '/index.ts', '/index.js'].map((x) => p + x)].find((x) => x.slice(1) in files);
            return hit
              ? { path: hit, namespace: 'moga-folder' }
              : {
                  errors: [{ text: `${a.path}: not in the component's folder` }],
                };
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
      Object.entries(schema.properties).map(([k, p]) => [
        k,
        {
          type: p.type,
          ...(p.default !== undefined ? { default: p.default } : {}),
        },
      ]),
    ),
  };
}

/** Default play time of an unframed Marketplace component, in seconds. */
export const PREVIEW_SECONDS = 3;

/** The frame a component is shown alone in: 1080p, the size its px props are written for. */
export const PREVIEW_FRAME = { width: 1920, height: 1080 } as const;

/** What of the values given a component is not its own: a param its schema does not have, or a value of the wrong kind. */
export function faultsIn(tag: string, attrs: Record<string, unknown>, schema: ComponentSchema): string[] {
  return Object.entries(attrs).flatMap(([name, v]) => {
    const p = schema.properties[name];
    if (!p) return [`<${tag}> has no prop "${name}"; its props: ${Object.keys(schema.properties).join(', ')}`];
    const why =
      p.type === 'number' && !(typeof v === 'number' || (typeof v === 'string' && v.trim() !== '' && !isNaN(Number(v))))
        ? 'is not a number'
        : p.type === 'boolean' && typeof v !== 'boolean' && v !== 'true' && v !== 'false'
          ? 'is not true or false'
          : p.type === 'array' && !Array.isArray(v) && typeof v !== 'string'
            ? 'is not a list'
            : p.enum && !p.enum.includes(String(v))
              ? `is not one of ${p.enum.join(', ')}`
              : undefined;
    return why ? [`<${tag}> ${name}: ${JSON.stringify(v)} ${why}`] : [];
  });
}

/**
 * A component shown on its own (look, the Hub's live preview): one element in a 1080p frame for `dur`
 * seconds. Placed as its schema's x-moga-preview says (how its publisher shows it: box, props, keyframes, length),
 * else over the whole frame, so nothing it draws is cut off however it sizes itself. Without keyframes it plays on its
 * own clock with its defaults; `animate` (a project's own component) also runs every animatable number from its
 * minimum to its maximum (else 0 to 1) over the first 80% of the time.
 */
export function previewDoc(
  tag: string,
  schema: ComponentSchema,
  o: {
    dur?: number;
    w?: number;
    h?: number;
    attrs?: Record<string, unknown>;
    anim?: unknown[];
    animate?: boolean;
  } = {},
): Doc {
  const hint = previewHint(schema);
  const dur = o.dur ?? hint.dur ?? 2;
  const attrs = o.attrs ?? hint.attrs ?? {};
  const anim =
    o.anim ??
    hint.anim ??
    // a component its publisher framed is shown as they framed it
    (!o.animate || Object.keys(hint).length
      ? []
      : Object.entries(schema.properties)
          .filter(([k, p]) => p['x-m3e-animatable'] && attrs[k] === undefined)
          .map(([k, p]) => ({
            prop: `attr:${k}`,
            at: 0,
            dur: dur * 0.8,
            from: p.minimum ?? 0,
            to: p.maximum ?? (typeof p.default === 'number' && p.default !== (p.minimum ?? 0) ? p.default : 1),
            ease: { curve: 'outCubic', dur: dur * 0.8 },
          })));
  const { width, height } = PREVIEW_FRAME;
  const w = o.w ?? hint.w ?? width;
  const h = o.h ?? hint.h ?? height;
  const el = {
    id: tag,
    type: 'component',
    props: {
      tag,
      x: hint.x ?? width / 2,
      y: hint.y ?? height / 2,
      w,
      h,
      attrs,
    },
    anim,
  };
  return {
    version: 2,
    meta: {
      title: schema.title || tag,
      width,
      height,
      fps: 30,
      background: '{md.sys.color.surface}',
      duration: dur,
    },
    elements: hint.under === 'cut' ? [shot('a', 0, dur / 2), shot('b', dur / 2, dur), el] : hint.under === 'shot' ? [shot('a', 0, dur), el] : [el],
  } as Doc;
}

/** A shot a component is previewed over (a transition, over two): a scheme colour, a big letter and a line of dots. */
function shot(id: 'a' | 'b', start: number, end: number) {
  const [bg, ink, dot] =
    id === 'a'
      ? ['{md.sys.color.surface-container-high}', '{md.sys.color.on-surface}', '{md.sys.color.primary}']
      : ['{md.sys.color.primary-container}', '{md.sys.color.on-primary-container}', '{md.sys.color.tertiary}'];
  const { width, height } = PREVIEW_FRAME;
  return {
    id: `shot-${id}`,
    type: 'composition',
    start,
    end,
    background: bg,
    elements: [
      {
        id: `${id}-letter`,
        type: 'text',
        props: {
          text: id.toUpperCase(),
          x: width / 2,
          y: height * 0.42,
          fontSize: 280,
          fontWeight: 700,
          color: ink,
        },
      },
      ...[0, 1, 2, 3, 4].map((k) => ({
        id: `${id}-dot${k}`,
        type: 'shape',
        props: {
          x: width / 2 - 240 + k * 120,
          y: height * 0.74,
          w: 48,
          h: 48,
          fill: dot,
          d: 'M24 0 A24 24 0 1 1 24 48 A24 24 0 1 1 24 0 Z',
        },
      })),
    ],
  };
}

/** A schema's x-moga-preview, each field kept only when it is the right kind (a bad one falls back, never fails). */
export function previewHint(schema: ComponentSchema): PreviewHint {
  const raw = schema['x-moga-preview'];
  if (!raw || typeof raw !== 'object') return {};
  const num = (v: unknown, lo: number, hi: number) => (typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi ? v : undefined);
  const { width, height } = PREVIEW_FRAME;
  const out: PreviewHint = {};
  const set = <K extends keyof PreviewHint>(k: K, v: PreviewHint[K] | undefined) => v !== undefined && (out[k] = v);
  set('w', num(raw.w, 16, width));
  set('h', num(raw.h, 16, height));
  set('x', num(raw.x, 0, width));
  set('y', num(raw.y, 0, height));
  set('dur', num(raw.dur, 0.2, 30));
  if (raw.attrs && typeof raw.attrs === 'object' && !Array.isArray(raw.attrs)) out.attrs = raw.attrs;
  if (Array.isArray(raw.anim)) out.anim = raw.anim;
  if (raw.under === 'cut' || raw.under === 'shot') out.under = raw.under;
  return out;
}
