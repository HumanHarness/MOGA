// What an `<Html>` page loads, read before it runs (runtime/page-document.ts): the page is in a frame with an origin of
// its own, which reaches neither the project nor the network, so the files its HTML, its style sheets and its modules
// name are read here and handed in with it. A project file comes from the project only (`read`); one at an https
// address, from there, with no credentials and no referrer, within limits, where the project says its pages may read
// from that domain (core/page-domains.ts), and never from this machine or a private network. A file that cannot be had is said by its address: a page is never drawn without a module, a style sheet or
// anything at a web address it names. A project file it asks for while it runs is read by the same rules (`later`).
import type { ImportSpecifier } from 'es-module-lexer/minimal';
import { bodyScript, headScript, PROJECT, type PageParts } from './page-document.ts';
import { mogaSheet, type MogaSheets } from './stage-fonts.ts';
import { domainRefused, domainsIn, publicAddress, THREE, THREE_VERSION } from '../core/page-domains.ts';

const MB = 1024 * 1024;
const LIMITS = { files: 2000, asks: 5000, bytes: 1024 * MB, webFile: 64 * MB, webFiles: 300, webMs: 20_000 };

const TYPES: Record<string, string> = {
  html: 'text/html',
  css: 'text/css',
  js: 'text/javascript',
  mjs: 'text/javascript',
  json: 'application/json',
  wasm: 'application/wasm',
  svg: 'image/svg+xml',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  avif: 'image/avif',
  gif: 'image/gif',
  woff: 'font/woff',
  woff2: 'font/woff2',
  ttf: 'font/ttf',
  otf: 'font/otf',
  mp4: 'video/mp4',
  webm: 'video/webm',
  mov: 'video/quicktime',
  mp3: 'audio/mpeg',
  m4a: 'audio/mp4',
  wav: 'audio/wav',
  ogg: 'audio/ogg',
};
const extension = (u: URL) => /\.([a-z0-9]+)$/i.exec(u.pathname)?.[1]?.toLowerCase() ?? '';
/** Whether a face's `unicode-range` holds a character: `U+20-7E`, `U+41`, or `U+4??` as CSS writes sixteen at a time. */
const holds = (range: string, char: number) =>
  [...range.matchAll(/U\+([0-9a-f]*)(\?*)(?:-([0-9a-f]+))?/gi)].some(([, from, any, to]) => {
    const low = parseInt(from + any!.replaceAll('?', '0'), 16);
    return low <= char && char <= (to ? parseInt(to, 16) : parseInt(from + any!.replaceAll('?', 'f'), 16));
  });
/** Where the faces read as they are needed are, as a page sees them. */
const FACES = `${PROJECT}.faces/`;
const NOTHING = /^(data|blob|about|javascript|mailto):|^#|^$/i;

/** Where the web version keeps the three.js MOGA ships (web/vite.config.ts `threeFiles`), read only when a page asks. */
export const threeFiles = (site: string) => new URL(`/assets/three-${THREE_VERSION}/`, site).href;

/** The project file an address of the page's names, by its path in the project; an error for one a page may not read. */
export function projectPath(u: URL): string {
  const parts = u.pathname.slice(1).split('/').map(decodeURIComponent);
  const bad = parts.some((p) => !p || p.startsWith('.') || /[/\\\0]/.test(p));
  // the pages made of a composition still in JSON (ops/json-as-tsx.ts) are the project's as those in pages/ are
  const page = parts.length > 4 && u.pathname.startsWith('/out/engine/pages/');
  // what MOGA keeps in a project beside its pages and media: its own files at the root, and what it makes
  const own = !page && (['out', 'node_modules', 'chats'].includes(parts[0]!) || (parts.length === 1 && /\.(json|jsonl|lock)$/i.test(parts[0]!)));
  if (bad || own) throw new Error(`${u.pathname.slice(1)}: a page cannot read this file`);
  return parts.join('/');
}

/** Whether a page's files may come from this address: public and https, by what the address says, and not MOGA's own. */
export const webAddress = (u: URL, own: string[]): boolean => publicAddress(u) && !own.includes(u.hostname.toLowerCase().replace(/\.$/, ''));

/** Whether what is at this address never changes: a published version of a package, at a host that never changes one.
 * The page's own files name it, so their hash says what it is. The same rule as `fixed_address` in
 * engine/src/outside/mod.rs (engine/fixture/outside/addresses.json holds both to it). */
export function fixedAddress(at: string): boolean {
  const version = String.raw`\d+\.\d+\.\d+(?:[-+][^/?#]*)?(?=[/?#]|$)`;
  const name = String.raw`(?:@[^/?#]+/)?[^/@?#]+@`;
  return new RegExp(`^https://(?:(?:cdn\\.jsdelivr\\.net/npm|unpkg\\.com)/${name}|cdnjs\\.cloudflare\\.com/ajax/libs/[^/?#]+/)${version}`).test(at);
}

export type PageReader = {
  /** The page whose files these are: a project's page is named by its own folder, and no file outside it. */
  page?: URL;
  /** A file of the project, by its path in it. */
  read(path: string): Promise<Response>;
  /** Where the three.js MOGA ships is. */
  three: string;
  /** The style sheets MOGA ships, which a converted component's page names. */
  sheets?: MogaSheets;
  /** Hosts that are MOGA's own: never read from as the web. */
  own: string[];
  signal?: AbortSignal;
  /** The web's fetch: another one in tests. */
  web?: typeof fetch;
  /** Nothing but what MOGA ships is read from the web. */
  offline?: boolean;
};

/** `ours`: one of MOGA's own, which may name others of its own. */
type Got = { blob: Blob; type: string; url: URL; ours?: boolean } | null;

/** Reads one page's files, counted together. */
export function pageFiles(o: PageReader) {
  const web = o.web ?? fetch;
  const got = new Map<string, Promise<Got>>();
  /** The files of faces that say which characters they hold, by the address each has in the page (`face`). */
  const faces = new Map<string, { at: URL; ours: boolean }>();
  /** What was read first that may be another the next time under the same name: from the web, or from elsewhere in the
   * project (engine/src/outside/cef.rs says the same of a page it draws). */
  let live: string | undefined;
  const folder = o.page?.href.startsWith(PROJECT) ? new URL('.', o.page).href : PROJECT;
  let bytes = 0,
    webFiles = 0,
    asks = 0;
  const count = (n: number) => {
    if ((bytes += n) > LIMITS.bytes) throw new Error(`the page's files are over ${LIMITS.bytes / MB} MB together`);
  };

  /** The domains the project lets its pages read from, by its moga.json when the page is read. */
  let domains: Promise<string[]> | undefined;
  const declared = () => (domains ??= o.read('moga.json').then(async (r) => (r.ok ? domainsIn(await r.json()) : [])));

  const fromWeb = async (u: URL): Promise<Got> => {
    if (o.offline) throw new Error(`${u.href}: a preview reads nothing from the web; import it to see it whole`);
    if (!webAddress(u, o.own)) throw new Error(`${u.href}: a page's files come from its project or from a public https address`);
    const refused = domainRefused(u, await declared());
    if (refused) throw new Error(`${u.href}: ${refused}`);
    if (!fixedAddress(u.href)) live ??= `loads ${u.href.slice(0, 200)}`;
    if (++webFiles > LIMITS.webFiles) throw new Error(`the page names over ${LIMITS.webFiles} files on the web`);
    const over = AbortSignal.timeout(LIMITS.webMs);
    const signal = o.signal ? AbortSignal.any([o.signal, over]) : over;
    let res: Response;
    try {
      res = await web(u.href, { credentials: 'omit', referrerPolicy: 'no-referrer', mode: 'cors', signal });
    } catch (e) {
      if (o.signal?.aborted) throw e;
      throw new Error(
        `${u.href}: it could not be read (${over.aborted ? 'it took too long' : 'no answer, or its server does not allow it'}); copy it into the project`,
      );
    }
    // where it was sent on to is known only now
    const end = new URL(res.url || u.href);
    if (!webAddress(end, o.own)) {
      void res.body?.cancel();
      throw new Error(`${u.href}: it was sent on to an address a page's files cannot come from`);
    }
    const elsewhere = domainRefused(end, await declared());
    if (elsewhere) {
      void res.body?.cancel();
      throw new Error(`${u.href}: it was sent on to ${end.hostname}, and ${elsewhere}`);
    }
    if (!res.ok) throw new Error(`${u.href}: HTTP ${res.status}`);
    const parts: Uint8Array<ArrayBuffer>[] = [];
    let size = 0;
    for (let reader = res.body?.getReader(), r; reader && !(r = await reader.read()).done;) {
      if ((size += r.value.byteLength) > LIMITS.webFile) {
        void reader.cancel();
        throw new Error(`${u.href}: it is over ${LIMITS.webFile / MB} MB`);
      }
      parts.push(r.value as Uint8Array<ArrayBuffer>);
    }
    count(size);
    const type = (res.headers.get('content-type') ?? '').split(';')[0]!.trim() || TYPES[extension(end)] || '';
    return { blob: new Blob(parts), type, url: end };
  };
  const fromProject = async (u: URL): Promise<Got> => {
    // MOGA's own, by the path it had where the page was written: not a file of the project, unless it has one there
    const sheet = o.sheets && mogaSheet(u.pathname);
    if (sheet && (/\/node_modules\//.test(u.pathname) || (await o.read(projectPath(u))).status === 404)) {
      const text = await o.sheets!(sheet);
      return text === null ? null : { blob: new Blob([text]), type: 'text/css', url: u, ours: true };
    }
    const path = projectPath(u);
    if (!u.href.startsWith(folder)) live ??= `reads ${path.slice(-200)} from outside its folder`;
    const res = await o.read(path);
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`${path}: ${res.status}`);
    const blob = await res.blob();
    count(blob.size);
    return { blob, type: TYPES[extension(u)] ?? (res.headers.get('content-type') ?? '').split(';')[0]!, url: u };
  };
  /** The file at an address, null for one the project does not have; read once. */
  const file = (u: URL): Promise<Got> => {
    const at = address(u);
    let f = got.get(at);
    if (f) return f;
    if (got.size >= LIMITS.files) throw new Error(`the page names over ${LIMITS.files} files`);
    const ours = THREE.find((t) => at.startsWith(t));
    if (ours)
      f = web(new URL(at.slice(ours.length), o.three).href, { signal: o.signal }).then(async (r) => {
        if (!r.ok) throw new Error(`${at}: MOGA's three.js has no such file`);
        return { blob: await r.blob(), type: 'text/javascript', url: u };
      });
    else f = u.href.startsWith(PROJECT) ? fromProject(u) : fromWeb(u);
    got.set(at, f);
    return f;
  };
  /** A face's file, read once: MOGA's own from where its sheet says, any other as the page's other files. */
  const face = (at: string): Promise<Got> => {
    const f = faces.get(at)!;
    if (!f.ours) return file(f.at);
    let g = got.get(at);
    if (!g)
      got.set(
        at,
        (g = web(f.at.href, { signal: o.signal }).then(async (r) => {
          if (!r.ok) throw new Error(`${f.at.href}: HTTP ${r.status}`);
          return { blob: await r.blob(), type: 'font/woff2', url: f.at };
        })),
      );
    return g;
  };
  return {
    file,
    /** The address a page has for the file of a face with a range of characters, read when the page first shows one of
     * them: a sheet for Chinese names over a hundred, of which a page needs a few. */
    face(at: URL, ours: boolean): string {
      const name = `${FACES}${encodeURIComponent(at.href)}`;
      faces.set(name, { at, ours });
      return name;
    },
    /** What was read that its address does not hold to one content, if anything. */
    live: () => live,
    /** A project file the page asks for while it runs; null when there is none it may have. */
    async later(at: string): Promise<Blob | null> {
      if (++asks > LIMITS.asks || !at.startsWith(PROJECT)) return null;
      const f = await (faces.has(at) ? face(at) : file(new URL(at))).catch(() => null);
      return f && f.blob.slice(0, f.blob.size, f.type);
    },
  };
}

/** An address without what does not name another file. */
function address(u: URL): string {
  const a = new URL(u);
  a.hash = '';
  if (a.href.startsWith(PROJECT)) a.search = '';
  return a.href;
}

type ImportMap = { imports?: Record<string, string>; scopes?: Record<string, Record<string, string>> };
const RELATIVE = /^(\.{0,2}\/|https?:|data:|blob:)/;
/** What a module's import names, as the page's import map has it: the longest name that fits, a scope's before all. */
function mapped(spec: string, from: URL, map: ImportMap, base: URL): URL {
  const plain = RELATIVE.test(spec) ? new URL(spec, from).href : spec;
  const inside = Object.keys(map.scopes ?? {})
    .filter((s) => from.href.startsWith(new URL(s, base).href))
    .sort((a, b) => b.length - a.length);
  for (const names of [...inside.map((s) => map.scopes![s]!), map.imports ?? {}])
    for (const key of Object.keys(names).sort((a, b) => b.length - a.length)) {
      const k = RELATIVE.test(key) ? new URL(key, base).href : key;
      if (plain === k) return new URL(names[key]!, base);
      if (k.endsWith('/') && plain.startsWith(k)) return new URL(plain.slice(k.length), new URL(names[key]!, base));
    }
  if (plain !== spec || RELATIVE.test(spec)) return new URL(plain);
  // three.js comes with MOGA: a page imports it by name with nothing to bring in
  if (spec === 'three') return new URL(THREE[0] + 'build/three.module.js');
  if (spec.startsWith('three/addons/')) return new URL(THREE[0] + 'examples/jsm/' + spec.slice('three/addons/'.length));
  throw new Error(`it imports "${spec}", which no import map of the page names`);
}

const CSS_URL = /\/\*[\s\S]*?\*\/|(@import\s+)?(?:url\(\s*(?:"([^"]*)"|'([^']*)'|([^)'"\s]*))\s*\)|(?<=@import\s+)(?:"([^"]*)"|'([^']*)'))/gi;
/** Paths a script writes out, which it may well load: read ahead so they are there at once. */
const PATHS =
  /(["'`])((?:https:\/\/|\.{0,2}\/)?[\w@%+~./-]+\.(?:png|jpe?g|webp|avif|gif|svg|json|glb|gltf|bin|hdr|exr|ktx2|woff2?|ttf|otf|mp4|webm|mp3|wav|css|js|mjs|wasm|glsl|frag|vert|txt|csv))\1/g;

/** The page at `src` (a project path, or an https address) with everything it names, ready to run under `shim`.
 * `picks`: it is asked which of its lines drew something, so a script written in it has the lines it has in the file. */
export async function readPage(html: string, at: URL, shim: string, files: ReturnType<typeof pageFiles>, picks = false): Promise<PageParts> {
  // loaded here and not above: the desktop's stage serves this file as it is, with no bundler to find a package by its
  // name, and never reads a page
  const { init, parse } = await import('es-module-lexer/minimal');
  await init();
  const token = `moga-${crypto.getRandomValues(new Uint32Array(3)).join('')}-`;
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const written = doc.querySelector('base[href]')?.getAttribute('href');
  const base = written ? new URL(written, at) : at;
  for (const b of doc.querySelectorAll('base, meta[http-equiv="refresh" i], meta[http-equiv="content-security-policy" i]')) b.remove();
  const parts: PageParts = { html: '', token, files: [], addresses: {}, modules: [], faces: {}, missing: [] };
  const add = (type: string, body: Blob | string, of?: string) => parts.files.push({ type, body, ...(of && { of }) }) - 1;
  const name = (i: number) => `${token}${i};`;
  const resolve = (raw: string, from: URL) => {
    try {
      return new URL(raw.trim(), from);
    } catch {
      return null;
    }
  };

  /** A file the page is drawn without. */
  const gone = (u: URL) => {
    const name = decodeURIComponent(u.pathname.slice(1));
    if (!parts.missing.includes(name)) parts.missing.push(name);
  };
  /** The number of the file an address names, as it is; -1 for one the project does not have. */
  const plain = new Map<string, Promise<number>>();
  const whole = (u: URL): Promise<number> => {
    const key = address(u);
    let n = plain.get(key);
    if (!n)
      plain.set(
        key,
        (n = files.file(u).then((f) => {
          if (parts.addresses[key] !== undefined) return parts.addresses[key]!;
          // one only written out in a script is asked for if the script does load it, and named then
          return f ? (parts.addresses[key] = add(f.type, f.blob)) : -1;
        })),
      );
    return n;
  };
  /** An address in markup or CSS as what the page loads instead; as it is where there is no such file. */
  const put = async (raw: string, from: URL): Promise<string> => {
    if (NOTHING.test(raw.trim())) return raw;
    const u = resolve(raw, from);
    if (!u) return raw;
    const i = await whole(u);
    if (i < 0) {
      gone(u);
      parts.addresses[address(u)] = -1;
    }
    return i < 0 ? u.href : name(i) + u.hash;
  };

  /** A sheet whose faces on the web that say which characters they hold name an empty file, their own listed for the page
   * to ask for (`parts.faces`). A face in the project is read with the page, as its other files are. */
  const ranged = (text: string, from: URL, ours: boolean): string =>
    text.replace(/@font-face\s*\{[^}]*\}/gi, (block) => {
      const range = /unicode-range\s*:/i.test(block) && !/url\(\s*["']?data:/i.test(block);
      // the first file is the one a browser takes: the others are for browsers that cannot read it
      const raw = range && /\burl\(\s*(?:"([^"]*)"|'([^']*)'|([^)'"\s]*))\s*\)/i.exec(block);
      const u = raw && resolve(raw[1] ?? raw[2] ?? raw[3] ?? '', from);
      if (!u || u.href.startsWith(PROJECT)) return block;
      const of = (name: string) => new RegExp(`[{;]\\s*${name}\\s*:\\s*([^;}]+)`, 'i').exec(block)?.[1]?.trim();
      const set = { weight: of('font-weight'), style: of('font-style'), stretch: of('font-stretch'), unicodeRange: of('unicode-range') };
      // the one with the space in it is read with the page: a family is measured by it, and a browser refused it tries
      // the family's others one after another
      const space = holds(set.unicodeRange ?? '', 0x20);
      if (space && !ours) return block;
      const at = files.face(u, ours);
      if (!space) parts.faces[at] = { family: (of('font-family') ?? '').replace(/^["']|["']$/g, ''), ...set };
      // a file each: of faces that name one file, a browser takes all to have failed with the first
      return block.replace(/\bsrc\s*:[^;}]*/gi, `src:url("${space ? at : name(add('font/woff2', ''))}")`);
    });
  const css = async (written: string, from: URL, inside: string[], ours = false): Promise<string> => {
    const text = ranged(written, from, ours);
    const out: (string | Promise<string>)[] = [];
    let last = 0;
    for (const m of text.matchAll(CSS_URL)) {
      const raw = m[2] ?? m[3] ?? m[4] ?? m[5] ?? m[6];
      if (raw === undefined || raw.startsWith(token)) continue;
      out.push(text.slice(last, m.index));
      last = m.index + m[0].length;
      if (raw.startsWith(FACES)) {
        out.push(
          files.later(raw).then((f) => (f ? `url("${name(add(f.type, f))}")` : Promise.reject(new Error(`${from.href}: a font of MOGA's could not be read`)))),
        );
      } else if (m[1] || m[5] !== undefined || m[6] !== undefined) out.push(sheet(raw, from, inside).then((s) => `${m[1] ?? ''}url("${s}")`));
      else out.push(put(raw, from).then((s) => `url("${s}")`));
    }
    out.push(text.slice(last));
    // the page's body is inside the canvas it is drawn in, not the root's child
    return (await Promise.all(out)).join('').replace(/\bhtml\s*>\s*body\b/g, 'html body');
  };
  /** A style sheet with its own files, and the sheets it imports. */
  const sheet = (raw: string, from: URL, inside: string[] = []): Promise<string> => {
    if (NOTHING.test(raw)) return Promise.resolve(raw);
    const u = resolve(raw, from);
    if (!u) return Promise.resolve(raw);
    const key = address(u);
    // a sheet that imports itself adds nothing the second time
    if (inside.includes(key)) return Promise.resolve('data:text/css,');
    // each place that names it has its own: two sheets that import each other never wait for each other
    return files.file(u).then(async (f) => {
      if (!f) {
        gone(u);
        return u.href;
      }
      const i = add('text/css', await css(await f.blob.text(), f.url, [...inside, key], f.ours));
      parts.addresses[key] ??= i;
      return name(i);
    });
  };

  let map: ImportMap = {};
  /** Every module read, none waiting for another: they may import each other. */
  const modules = new Map<string, Promise<void>>();
  const module = (u: URL, by: string) => {
    const key = address(u);
    if (!modules.has(key))
      modules.set(
        key,
        files.file(u).then(async (f) => {
          if (!f) throw new Error(`${by} imports ${shown(u)}, which is not in the project`);
          const type = /json|css|wasm/.test(f.type) ? f.type : 'text/javascript';
          parts.modules.push(key);
          parts.addresses[key] = add(type, type === 'text/javascript' ? await script(await f.blob.text(), f.url, shown(u)) : f.blob, shown(u));
        }),
      );
  };
  const shown = (u: URL) => (u.href.startsWith(PROJECT) ? decodeURIComponent(u.pathname.slice(1)) : u.href);

  /** A script with what it imports read too, each import by the whole address of its file. */
  const script = async (text: string, from: URL, by: string): Promise<string> => {
    const waits: Promise<unknown>[] = [];
    let imports: readonly ImportSpecifier[] = [];
    try {
      [imports] = parse(text);
    } catch {
      // not a module, and with nothing this reads in it; a broken one says so itself when it runs
      if (/\bimport\s*\(/.test(text)) throw new Error(`${by}: its import() could not be read`);
    }
    let out = '',
      last = 0;
    for (const i of [...imports].sort((a, b) => a.ss - b.ss)) {
      if (i.d === -2) {
        out += text.slice(last, i.s) + `self.__mogaMeta(${JSON.stringify(from.href)})`;
        last = i.e;
        continue;
      }
      const spec = i.n;
      if (spec === undefined) {
        // an address worked out from a path written there, as `new URL('./x.js', import.meta.url)`: that module
        const said = text.slice(i.s, i.e);
        for (const m of said.matchAll(PATHS)) {
          const u = /\.m?js$/.test(m[2]!) && resolve(m[2]!, /import\.meta\.url/.test(said) ? from : base);
          if (u) module(u, by);
        }
        out += text.slice(last, i.s) + `self.__mogaModule(${text.slice(i.s, i.e)}, ${JSON.stringify(from.href)})`;
        last = i.e;
        continue;
      }
      if (/^(data|blob):/.test(spec)) continue;
      const u = mapped(spec, from, map, base);
      module(u, by);
      out += text.slice(last, i.s) + (i.d >= 0 ? JSON.stringify(address(u)) : address(u));
      last = i.e;
    }
    out += text.slice(last);
    // a path it writes out: beside the page, or beside the module where it says so
    for (const m of text.matchAll(PATHS)) {
      const own = /^\s*,\s*import\.meta\.url/.test(text.slice(m.index + m[0].length, m.index + m[0].length + 40));
      const u = resolve(m[2]!, own ? from : base);
      if (!u || !u.href.startsWith(PROJECT)) continue;
      waits.push(whole(u).catch(() => {}));
    }
    await Promise.all(waits);
    return out;
  };

  const waits: Promise<unknown>[] = [];
  const attribute = (el: Element, attr: string, to: (raw: string) => Promise<string>) => {
    const raw = el.getAttribute(attr);
    if (raw !== null) waits.push(to(raw).then((v) => el.setAttribute(attr, v)));
  };
  for (const el of doc.querySelectorAll('script[type="importmap" i]')) {
    const m = JSON.parse(el.textContent || '{}') as ImportMap;
    map = { imports: { ...map.imports, ...m.imports }, scopes: { ...map.scopes, ...m.scopes } };
    el.remove();
  }
  if (doc.querySelector('iframe[src], iframe[srcdoc], frame, object[data], embed[src]'))
    throw new Error('it shows another page inside it, which cannot be drawn here');
  for (const el of doc.querySelectorAll('[integrity], [crossorigin], [loading="lazy"]'))
    for (const a of ['integrity', 'crossorigin', 'loading']) el.removeAttribute(a);
  for (const el of doc.querySelectorAll('link[href]')) {
    if (/\bstylesheet\b/i.test(el.getAttribute('rel') ?? '')) attribute(el, 'href', (raw) => sheet(raw, base));
    else el.remove();
  }
  for (const el of doc.querySelectorAll('style')) waits.push(css(el.textContent ?? '', base, []).then((t) => void (el.textContent = t)));
  for (const el of doc.querySelectorAll('[style*="url(" i]')) attribute(el, 'style', (raw) => css(raw, base, []));
  for (const el of doc.querySelectorAll('img, source, video, audio, track, input[type="image"]')) {
    for (const a of ['src', 'poster']) attribute(el, a, (raw) => put(raw, base));
    attribute(el, 'srcset', async (raw) =>
      /^\s*data:/.test(raw)
        ? raw
        : (
            await Promise.all(
              raw.split(/,\s+/).map(async (p) => {
                const [u, ...size] = p.trim().split(/\s+/);
                return [await put(u ?? '', base), ...size].join(' ');
              }),
            )
          ).join(', '),
    );
  }
  for (const el of doc.querySelectorAll('image, use, feImage')) for (const a of ['href', 'xlink:href']) attribute(el, a, (raw) => put(raw, base));
  for (const el of doc.querySelectorAll('script')) {
    const type = (el.getAttribute('type') ?? '').trim().toLowerCase();
    const isModule = type === 'module';
    if (!isModule && type && !/^(text|application)\/(java|ecma|x-java)script$/.test(type)) continue;
    const src = el.getAttribute('src');
    if (src === null) {
      const own = el.textContent ?? '';
      const unix = html.replace(/\r\n?/g, '\n');
      const before = picks ? unix.slice(0, Math.max(0, unix.indexOf(own))).split('\n').length - 1 : 0;
      const placed = (t: string) => (picks ? `${'\n'.repeat(before)}${t}\n//# sourceURL=${at.href}` : t);
      waits.push(script(own, base, 'the page').then((t) => void (el.textContent = placed(t).replace(/<\/script/gi, '<\\/script'))));
      continue;
    }
    if (NOTHING.test(src)) continue;
    const u = resolve(src, base);
    if (!u) continue;
    if (isModule) {
      // imported by its address, so that a module that imports this one has the same
      module(u, 'the page');
      el.removeAttribute('src');
      el.textContent = `import ${JSON.stringify(address(u))};`;
      continue;
    }
    waits.push(
      files.file(u).then(async (f) => {
        if (!f) throw new Error(`${shown(u)}: the page's script is not in the project`);
        el.setAttribute('src', name(add('text/javascript', await script(await f.blob.text(), f.url, shown(u)), shown(u))));
      }),
    );
  }
  await Promise.all(waits);
  // a module may name more while the last ones are read
  for (let n = -1; n !== modules.size;) {
    n = modules.size;
    await Promise.all(modules.values());
  }

  doc.head.insertAdjacentHTML('afterbegin', headScript(shim, base.href));
  if (parts.modules.length) {
    const m = doc.createElement('script');
    m.type = 'importmap';
    m.textContent = `${token}map;`;
    doc.head.querySelector('script')!.after(m);
  }
  doc.body.insertAdjacentHTML('afterbegin', bodyScript);
  parts.html = (doc.doctype ? new XMLSerializer().serializeToString(doc.doctype) : '') + doc.documentElement.outerHTML;
  return parts;
}
