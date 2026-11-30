// A MOGA project on disk:
//   moga.json                 { name, tokens: "<path to DTCG tokens.json>" }
//   assets/<name>.json        reusable element: { description, type, props, anim, preview? }
//   compositions/<name>.json  timeline: { meta, scenes[], notes[] }, layers reference assets with "use"
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
export const MG = require('../core/core.js');
export const REPO = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');

const readJSON = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));
const writeJSON = (p, v) => {
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, JSON.stringify(v, null, 2) + '\n');
};
const NAME = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
const checkName = (n, kind) => {
  if (!NAME.test(n || '')) throw new Error(`invalid ${kind} name "${n}" (letters, digits, _ and -)`);
};

export function findProject(start = process.cwd()) {
  let d = path.resolve(start);
  for (;;) {
    if (fs.existsSync(path.join(d, 'moga.json'))) return d;
    const up = path.dirname(d);
    if (up === d) return null;
    d = up;
  }
}

export class Project {
  constructor(dir) {
    this.dir = path.resolve(dir);
    this.config = readJSON(path.join(this.dir, 'moga.json'));
  }
  get name() {
    return this.config.name || path.basename(this.dir);
  }
  tokens() {
    const p = this.config.tokens ? path.resolve(this.dir, this.config.tokens) : path.join(REPO, 'tokens/tokens.json');
    return readJSON(p);
  }
  file(kind, name) {
    checkName(name, kind === 'assets' ? 'asset' : 'composition');
    return path.join(this.dir, kind, name + '.json');
  }
  list(kind) {
    const d = path.join(this.dir, kind);
    return fs.existsSync(d)
      ? fs
          .readdirSync(d)
          .filter((f) => f.endsWith('.json'))
          .map((f) => f.slice(0, -5))
          .sort()
      : [];
  }
  get(kind, name) {
    const f = this.file(kind, name);
    if (!fs.existsSync(f)) throw new Error(`${kind === 'assets' ? 'asset' : 'composition'} "${name}" not found`);
    return readJSON(f);
  }
  put(kind, name, value) {
    writeJSON(this.file(kind, name), value);
    return value;
  }
  remove(kind, name) {
    fs.rmSync(this.file(kind, name));
  }
  assets() {
    return Object.fromEntries(this.list('assets').map((n) => [n, this.get('assets', n)]));
  }

  // The stage runs a single self-contained doc: inline the assets a composition uses.
  stageDoc(composition) {
    const doc = this.get('compositions', composition);
    return { ...doc, assets: { ...this.assets(), ...doc.assets } };
  }
  // An asset previewed alone: one scene, centred, long enough for its entrance to settle.
  assetDoc(name) {
    const a = this.get('assets', name);
    const tokens = MG.flattenTokens(this.tokens());
    const c = MG.compile({ scenes: [{ id: 'x', start: 0, end: 1, layers: [{ id: name, use: name }] }], assets: { [name]: a } }, this.tokens());
    let settle = 0;
    for (const seg of c.scenes[0].layers[0].anim) {
      const ref = seg.ease || '{motion.spring.spatial.default}';
      const t = tokens[String(ref).slice(1, -1)];
      settle = Math.max(settle, seg.at + (t ? MG.settleTime(t.value.stiffness, t.value.damping) : 0.5));
    }
    const end = Math.max(2, Math.ceil((settle + 1.2) * 30) / 30);
    const preview = a.preview || {};
    return {
      meta: { title: name, width: 1920, height: 1080, fps: 30, background: preview.background || '{color.surface}' },
      assets: { [name]: a },
      scenes: [{ id: 'preview', start: 0, end, layers: [{ id: name, use: name, props: { x: 960, y: 540, ...preview.props } }] }],
      notes: [],
    };
  }
  compiled(target) {
    const doc = target.asset ? this.assetDoc(target.asset) : this.stageDoc(target.composition);
    return MG.compile(doc, this.tokens());
  }
}

// RFC 6902 subset (add, replace, remove, test) so agents can make surgical edits.
export function applyPatch(doc, ops) {
  const out = structuredClone(doc);
  for (const op of ops) {
    const keys = op.path
      .split('/')
      .slice(1)
      .map((k) => k.replace(/~1/g, '/').replace(/~0/g, '~'));
    const last = keys.pop();
    let parent = out;
    for (const k of keys) {
      if (parent[k] === undefined) throw new Error(`patch path ${op.path} does not exist`);
      parent = parent[k];
    }
    const idx = Array.isArray(parent) ? (last === '-' ? parent.length : Number(last)) : last;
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
