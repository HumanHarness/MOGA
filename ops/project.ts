// A MOGA project on disk:
//   moga.json                 { name, tokens?: "<path to extra DTCG tokens, merged over the kit's>" }
//   assets/<name>.json        reusable element: { description, type, props, anim, preview? }
//   compositions/<name>.json  timeline: { meta, scenes[], notes[] }, layers reference assets with "use"
// Component layers use the m3e-kit custom elements vendored in vendor/m3e-kit.
import fs from 'node:fs';
import path from 'node:path';
import * as MG from '../core/core.ts';
import type { Asset, Compiled, Components, Doc, TokenTree } from '../core/types.ts';

export { MG };
export const REPO = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');

export type Kind = 'assets' | 'compositions';
export type Target = { composition: string; asset?: undefined } | { asset: string; composition?: undefined };
type Config = { name?: string; tokens?: string };

const readJSON = <T = any>(p: string): T => JSON.parse(fs.readFileSync(p, 'utf8'));
const writeJSON = (p: string, v: unknown) => {
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, JSON.stringify(v, null, 2) + '\n');
};
const NAME = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
const checkName = (n: string, kind: string) => {
  if (!NAME.test(n || '')) throw new Error(`invalid ${kind} name "${n}" (letters, digits, _ and -)`);
};

export function findProject(start = process.cwd()): string | null {
  let d = path.resolve(start);
  for (;;) {
    if (fs.existsSync(path.join(d, 'moga.json'))) return d;
    const up = path.dirname(d);
    if (up === d) return null;
    d = up;
  }
}

export class Project {
  dir: string;
  config: Config;
  constructor(dir: string) {
    this.dir = path.resolve(dir);
    this.config = readJSON(path.join(this.dir, 'moga.json'));
  }
  get name(): string {
    return this.config.name || path.basename(this.dir);
  }
  tokens(): TokenTree {
    // m3e-kit's tokens, MOGA's video additions, then the project's own (moga.json "tokens")
    const own = this.config.tokens ? readJSON(path.resolve(this.dir, this.config.tokens)) : {};
    return MG.mergeTokens(readJSON(path.join(REPO, 'vendor/m3e-kit/tokens.json')), readJSON(path.join(REPO, 'tokens/tokens.json')), own);
  }
  // the component kit: m3e-kit custom elements and their prop schemas (scripts/sync-m3e.ts)
  components(): Components {
    return readJSON(path.join(REPO, 'vendor/m3e-kit/schemas.json'));
  }
  file(kind: Kind, name: string): string {
    checkName(name, kind === 'assets' ? 'asset' : 'composition');
    return path.join(this.dir, kind, name + '.json');
  }
  list(kind: Kind): string[] {
    const d = path.join(this.dir, kind);
    return fs.existsSync(d)
      ? fs
          .readdirSync(d)
          .filter((f) => f.endsWith('.json'))
          .map((f) => f.slice(0, -5))
          .sort()
      : [];
  }
  get(kind: 'assets', name: string): Asset;
  get(kind: 'compositions', name: string): Doc;
  get(kind: Kind, name: string): Asset | Doc {
    const f = this.file(kind, name);
    if (!fs.existsSync(f)) throw new Error(`${kind === 'assets' ? 'asset' : 'composition'} "${name}" not found`);
    return readJSON(f);
  }
  put<T>(kind: Kind, name: string, value: T): T {
    writeJSON(this.file(kind, name), value);
    return value;
  }
  remove(kind: Kind, name: string): void {
    fs.rmSync(this.file(kind, name));
  }
  assets(): Record<string, Asset> {
    return Object.fromEntries(this.list('assets').map((n) => [n, this.get('assets', n)]));
  }

  // The stage runs a single self-contained doc: inline the assets a composition uses.
  stageDoc(composition: string): Doc {
    const doc = this.get('compositions', composition);
    return { ...doc, assets: { ...this.assets(), ...doc.assets } };
  }
  // An asset previewed alone: one scene, centred, long enough for its entrance to settle.
  assetDoc(name: string): Doc {
    const a = this.get('assets', name);
    const tokens = MG.flattenTokens(this.tokens());
    const c = MG.compile({ scenes: [{ id: 'x', start: 0, end: 1, layers: [{ id: name, use: name }] }], assets: { [name]: a } }, this.tokens());
    let settle = 0;
    for (const seg of c.scenes[0].layers[0].anim) {
      const ref = seg.ease || '{md.sys.motion.spring.standard.spatial.default}';
      const t = tokens[String(ref).slice(1, -1)];
      settle = Math.max(settle, seg.at + (t ? MG.settleTime(t.value.stiffness, t.value.damping) : 0.5));
    }
    const end = Math.max(2, Math.ceil((settle + 1.2) * 30) / 30);
    const preview = a.preview || {};
    return {
      meta: { title: name, width: 1920, height: 1080, fps: 30, background: preview.background || '{md.sys.color.surface}' },
      assets: { [name]: a },
      scenes: [{ id: 'preview', start: 0, end, layers: [{ id: name, use: name, props: { x: 960, y: 540, ...preview.props } }] }],
      notes: [],
    };
  }
  compiled(target: Target): Compiled {
    const doc = target.asset !== undefined ? this.assetDoc(target.asset) : this.stageDoc(target.composition);
    return MG.compile(doc, this.tokens());
  }
}

// RFC 6902 subset (add, replace, remove, test) so agents can make surgical edits.
export type PatchOp = { op: 'add' | 'replace' | 'remove' | 'test'; path: string; value?: unknown };
export function applyPatch<T>(doc: T, ops: PatchOp[]): T {
  const out = structuredClone(doc);
  for (const op of ops) {
    const keys = op.path
      .split('/')
      .slice(1)
      .map((k) => k.replace(/~1/g, '/').replace(/~0/g, '~'));
    const last = keys.pop() ?? '';
    // JSON documents are untyped trees here; the result is validated by compiling it
    let parent: any = out;
    for (const k of keys) {
      if (parent[k] === undefined) throw new Error(`patch path ${op.path} does not exist`);
      parent = parent[k];
    }
    const idx: any = Array.isArray(parent) ? (last === '-' ? parent.length : Number(last)) : last;
    if (op.op === 'add') {
      if (Array.isArray(parent)) parent.splice(idx, 0, op.value);
      else parent[idx] = op.value;
    } else if (op.op === 'replace') {
      if (!(idx in parent)) throw new Error(`patch path ${op.path} does not exist`);
      parent[idx] = op.value;
    } else if (op.op === 'remove') {
      if (Array.isArray(parent)) parent.splice(idx, 1);
      else delete parent[idx];
    } else if (op.op === 'test') {
      if (JSON.stringify(parent[idx]) !== JSON.stringify(op.value)) throw new Error(`patch test failed at ${op.path}`);
    } else throw new Error(`unsupported patch op ${op.op}`);
  }
  return out;
}
