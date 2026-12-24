// The components a composition in TSX can place: each file of the project's packages (packages/@scope/pack/*.tsx)
// and of components/ that declares its params, with the line that imports it, what it is (its opening comment's first
// sentence) and its params. Read from the files with the format's own reader, compiling nothing (issue #1375: the
// compose mode lists them).
import fs from 'node:fs';
import path from 'node:path';
import { metaOf } from '../core/tsx-meta.ts';
import { isPart } from './tsx-files.ts';
import { parseTsx } from './tsx-parse.ts';

export type TsxParam = { type: string; default?: unknown; min?: number; max?: number };
export type TsxComponent = {
  /** the tag it is placed as, e.g. TitleCard */
  tag: string;
  /** what imports it from a file in compositions/ */
  from: string;
  description: string;
  params: Record<string, TsxParam>;
};

/** The value of a literal written in source (`{ type: 'number', default: 0.2, min: -1 }`): strings, numbers, booleans,
 * null, and lists and objects of them; anything else (an expression) is undefined. */
export function literalOf(src: string): unknown {
  let i = 0;
  const space = () => {
    while (i < src.length) {
      if (/\s|,/.test(src[i]!)) i++;
      else if (src.startsWith('//', i)) i = src.indexOf('\n', i) < 0 ? src.length : src.indexOf('\n', i);
      else if (src.startsWith('/*', i)) i = src.indexOf('*/', i) < 0 ? src.length : src.indexOf('*/', i) + 2;
      else break;
    }
  };
  const fail = () => {
    throw new Error('not a literal');
  };
  const string = (q: string) => {
    let out = '';
    for (i++; i < src.length && src[i] !== q; i++) out += src[i] === '\\' ? JSON.parse(`"\\${src[++i]}"`) : src[i];
    i++;
    return out;
  };
  const value = (): unknown => {
    space();
    const c = src[i];
    if (c === '{') {
      i++;
      const o: Record<string, unknown> = {};
      for (space(); src[i] !== '}'; space()) {
        if (i >= src.length) fail();
        const word = /^[\w$]+/.exec(src.slice(i))?.[0];
        const key = src[i] === '"' || src[i] === "'" ? string(src[i]!) : (word ?? fail());
        if (word !== undefined && src[i] !== '"' && src[i] !== "'") i += word.length;
        space();
        if (src[i++] !== ':') fail();
        o[key as string] = value();
      }
      i++;
      return o;
    }
    if (c === '[') {
      i++;
      const a: unknown[] = [];
      for (space(); src[i] !== ']'; space()) {
        if (i >= src.length) fail();
        a.push(value());
      }
      i++;
      return a;
    }
    if (c === '"' || c === "'") return string(c);
    const word = /^(-?\d*\.?\d+(?:e[+-]?\d+)?|true|false|null)/.exec(src.slice(i))?.[0] ?? fail();
    i += (word as string).length;
    return JSON.parse(word as string);
  };
  try {
    const v = value();
    space();
    return i >= src.replace(/;\s*$/, '').length ? v : undefined;
  } catch {
    return undefined;
  }
}

/** The tag a file is imported as: its name in PascalCase (title-card.tsx: TitleCard). */
const tagOf = (file: string) =>
  path
    .basename(file, '.tsx')
    .split(/[-_.]/)
    .filter(Boolean)
    .map((w) => w[0]!.toUpperCase() + w.slice(1))
    .join('');

/** The first sentence of the comment a file opens with, without the `<tag> (where it came from):` it may start with. */
function descriptionOf(src: string): string {
  const head = /^(?:\/\/[^\n]*\n)+/.exec(src)?.[0] ?? '';
  const text = head
    .split('\n')
    .map((l) => l.replace(/^\/\/\s?/, ''))
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^<[\w-]+>(?: \([^)]*\))?:\s*/, '');
  return /^.*?[.!?](?=\s|$)/.exec(text)?.[0] ?? text;
}

// The format's composition limits apply independently. Metadata never sets an instance's placement.
export function previewTiming(tree: ReturnType<typeof parseTsx>) {
  const preview = metaOf(tree).preview;
  const duration = preview && typeof preview === 'object' && 'duration' in preview && preview.duration;
  const fps = preview && typeof preview === 'object' && 'fps' in preview && preview.fps;
  return {
    duration: typeof duration === 'number' && duration > 0 && duration <= 86400 ? duration : 2,
    fps: typeof fps === 'number' && fps >= 1 && fps <= 240 ? fps : 30,
  };
}

function read(file: string, from: string) {
  const src = fs.readFileSync(file, 'utf8');
  if (!/export const params\b/.test(src)) return null;
  let tree: ReturnType<typeof parseTsx>;
  try {
    tree = parseTsx(src);
  } catch {
    return null;
  }
  const top = tree.tops.find((t) => /^export const params\s*=/.test(t.src))?.src;
  const params = top === undefined ? undefined : literalOf(top.replace(/^export const params\s*=\s*/, ''));
  if (!params || typeof params !== 'object' || Array.isArray(params)) return null;
  const component: TsxComponent = { tag: tagOf(file), from, description: descriptionOf(src), params: params as Record<string, TsxParam> };
  return { component, tree };
}

const files = (dir: string): string[] =>
  fs.existsSync(dir)
    ? fs
        .readdirSync(dir, { withFileTypes: true })
        .flatMap((e) => (e.isDirectory() ? files(path.join(dir, e.name)) : e.isFile() && e.name.endsWith('.tsx') ? [path.join(dir, e.name)] : []))
    : [];

/** The project's components a TSX composition can place, sorted by tag. */
export function tsxComponents(projectDir: string): TsxComponent[] {
  return definitions(projectDir)
    .filter(({ file }) => !isPart(file))
    .map(({ file, from }) => read(file, from)?.component)
    .filter((c): c is TsxComponent => !!c)
    .sort((a, b) => a.tag.localeCompare(b.tag) || a.from.localeCompare(b.from));
}

function definitions(projectDir: string) {
  const pkgs = path.join(projectDir, 'packages');
  const own = path.join(projectDir, 'components');
  return [
    ...files(pkgs).map((file) => ({ file, from: path.relative(pkgs, file).split(path.sep).join('/') })),
    ...files(own).map((file) => ({ file, from: '../components/' + path.relative(own, file).split(path.sep).join('/') })),
  ];
}

/** Only open import paths from the same catalogue as search. Never join a caller's path to the project. */
export function tsxDefinition(dir: string, name: string) {
  if (!name.endsWith('.tsx')) return;
  const entry = definitions(dir).find((d) => d.from === name);
  const def = entry && read(entry.file, entry.from);
  if (!entry || !def) throw new Error(`unknown component "${name}"`);
  return { ...def.component, file: entry.file, timing: previewTiming(def.tree) };
}
