// A picked placement travels as an ordinary source package. Keep its graph in the same scope,
// and only include dependencies reached from that placement (never the rest of the project).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { dependencies, compLayers, reads } from '../core/tsx-dependencies.ts';
import { printTree, formatOf, freeId, type TsxEl, type TsxTree } from '../core/tsx-tree.ts';
import { valueOf } from '../core/tsx-values.ts';
import { controls } from '../core/tool-bindings.ts';
import { parseTsx } from './tsx-parse.ts';
import { loadFormat } from './format-load.ts';
import { compileTsxSources } from './tsx-compile.ts';
import { componentSource } from './registry/component-source.ts';
import { NAME, VERSION, fileName, readAny, MAX_BYTES, MAX_FILES, SOURCE_COMPONENT } from './package-format.ts';
import { packSource, type SourceMeta } from './source-packages.ts';
import { createContext, type Context } from './context.ts';
import { initProject } from './projects.ts';
import { runOperation } from './operation.ts';
import { coverOf } from './item-covers.ts';

type PickLayer = { composition: string; element: string };
type Options = PickLayer & Partial<SourceMeta> & { to?: string; preview?: boolean; expected?: string };
function seconds(el: TsxEl, key: string, fallback: number) {
  if (el.attrs[key] === undefined) return fallback;
  const v = valueOf(el.attrs[key]!);
  if (v.kind !== 'number' || !Number.isFinite(v.n)) throw new Error(el.id + '.' + key + ' needs a literal time to export');
  return v.n;
}
function walk(nodes: TsxEl[], visit: (n: TsxEl) => void) {
  for (const n of nodes) {
    visit(n);
    walk(n.children, visit);
  }
}

function selection(tree: TsxTree, id: string) {
  const root = tree.root[0],
    format = formatOf(tree);
  if (root?.tag !== 'Composition' || !format?.duration || !format.fps || !format.width || !format.height) throw new Error('Expected a timed TSX composition');
  const layers = compLayers(tree);
  const target = layers.filter((l) => l.id === id);
  if (target.length !== 1) throw new Error('Expected one layer named ' + id);
  const selected = new Set([id]);
  const { edges } = dependencies(tree);
  const required = new Map(layers.map((l) => [l.id, new Set<string>()]));
  for (const e of edges) required.get(e.to.layer)?.add(e.from.layer);
  // A template may read a control inside an interpolation.
  for (const layer of layers)
    walk([layer], (n) => {
      for (const src of Object.values(n.attrs)) {
        for (const part of src.matchAll(/\$\{([^{}]+)\}/g)) {
          for (const r of reads('{' + part[1] + '}')) if (required.has(r.id)) required.get(layer.id)?.add(r.id);
        }
      }
    });
  // In a masked group the first child supplies the mask for all following children.
  const below = (node: TsxEl) => (node.tag === 'Group' || node.tag === 'Track' ? compLayers({ ...tree, root: [node] }) : [node]);
  walk(root.children, (node) => {
    if (node.tag !== 'Group' || !node.attrs.mask) return;
    const [mask, ...content] = node.children.filter((c) => !['Note', 'Marker', 'Section'].includes(c.tag));
    if (mask) for (const layer of content.flatMap(below)) for (const input of below(mask)) required.get(layer.id)?.add(input.id);
  });
  for (const key of selected) for (const dep of required.get(key) ?? []) selected.add(dep);
  let start = 0,
    duration = format.duration;
  const keep = (n: TsxEl, base: number, end: number): TsxEl[] => {
    const container = n.tag === 'Group' || n.tag === 'Track';
    if (!container && !selected.has(n.id)) return [];
    if (container && !compLayers({ ...tree, root: [n] }).some((l) => selected.has(l.id))) return [];
    const at = base + seconds(n, 'start', 0);
    const until = Math.min(end, at + seconds(n, 'duration', end - at));
    if (n.id === id) {
      start = at;
      duration = until - at;
    }
    if (container) {
      if (seconds(n, 'speed', 1) !== 1 || seconds(n, 'offset', 0) !== 0) throw new Error('Cannot isolate a retimed group: ' + n.id);
      const children = n.children.flatMap((c) => keep(c, at, until));
      // Track mute/solo, edit locks and sync belong to the editor, not to the placed clip.
      if (n.tag === 'Track') return children;
      return [{ ...n, children }];
    }
    // HTML uses the enclosing clip length for its clock. After extraction a component
    // compiles without that outer timeline, so preserve the source length explicitly.
    if (n.tag === 'Html' && n.attrs.duration === undefined) n.attrs.duration = '{' + (until - at) + '}';
    return [n];
  };
  const nodes = root.children.flatMap((n) => keep(n, 0, format.duration));
  if (duration <= 0 || start < 0) throw new Error('The layer has no visible time span');
  const ids = new Set<string>();
  walk(nodes, (n) => ids.add(n.id));
  const frame = freeId('placement', ids);
  const attrs: Record<string, string> = { x: '{' + -format.width / 2 + '}', y: '{' + -format.height / 2 + '}' };
  if (start) {
    if (selected.size === 1 && nodes.length === 1 && nodes[0]?.id === id) delete nodes[0].attrs.start;
    else attrs.offset = '{' + start + '}';
  }
  const unresolved = dependencies({ ...tree, root: [{ ...root, children: nodes }] }).diagnostics;
  if (unresolved.length) throw new Error('Cannot resolve ' + unresolved.join(', '));
  const preview = { duration, fps: format.fps };
  const linked = controls(tree).filter((c) => typeof c.element === 'string' && selected.has(c.element));
  const meta = { preview, placement: { element: id, start, width: format.width, height: format.height }, ...(linked.length ? { controls: linked } : {}) };
  const top: TsxTree = {
    $tsx: 1,
    form: 'fn',
    name: 'Placement',
    tops: [
      ...tree.tops.filter((t) => t.id.startsWith('import:')),
      { id: 'export:meta', src: 'export const meta = ' + JSON.stringify(meta) + ';' },
      { id: 'export:params', src: 'export const params = {};' },
    ],
    root: [{ id: frame, tag: 'Group', attrs, children: nodes }],
  };
  return { top, meta, start, preview, layers: layers.filter((l) => selected.has(l.id)).map((l) => l.id) };
}

function checkedPath(dir: string, rel: string) {
  if (
    !/^(components|compositions|packages|media|pages)\//.test(rel) ||
    rel.split('/').some((p) => !p || p.startsWith('.') || p === 'node_modules') ||
    /[\\:\0]/.test(rel)
  )
    throw new Error('Outside project source: ' + rel);
  let file = dir;
  for (const part of rel.split('/')) {
    file = path.join(file, part);
    if (!fs.existsSync(file) || fs.lstatSync(file).isSymbolicLink()) throw new Error('Missing or linked dependency: ' + rel);
  }
  const stat = fs.statSync(file);
  if (!stat.isFile() || stat.size > MAX_BYTES) throw new Error('Invalid dependency: ' + rel);
  return file;
}

function read(dir: string, rel: string) {
  const file = checkedPath(dir, rel);
  if (rel.startsWith('media/') || !file.endsWith('.tsx')) throw new Error('Invalid dependency: ' + rel);
  return fs.readFileSync(file, 'utf8');
}

async function prepare(dir: string, pick: PickLayer, name?: string) {
  await loadFormat();
  const rel = 'compositions/' + pick.composition + '.tsx';
  const { top, meta, start, preview, layers } = selection(parseTsx(read(dir, rel)), pick.element);
  const tag =
    pick.element
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, '-')
      .replace(/^-+/, '')
      .slice(0, 64) || 'layer';
  if (!SOURCE_COMPONENT.test(tag)) throw new Error('Invalid layer name');
  const files = new Map<string, string>();
  const resources = new Map<string, Uint8Array | string>();
  const active = new Set<string>();
  const graph = rel.replace(/\.tsx$/, '.graph.json');
  if (fs.existsSync(path.join(dir, graph))) {
    const data = JSON.parse(fs.readFileSync(checkedPath(dir, graph), 'utf8')) as { layers?: Record<string, unknown> };
    const entries = Object.entries(data.layers ?? {}).filter(([id]) => layers.includes(id));
    if (entries.length) resources.set(tag + '.graph.json', JSON.stringify({ layers: Object.fromEntries(entries) }));
  }
  const assets = new Set<string>();
  const scoped = name ?? '@local/' + tag;
  if (!scoped.startsWith('@') || !NAME.test(scoped)) throw new Error('Expected @scope/name');
  const seen = new Set<string>();
  const hash = crypto.createHash('sha256');
  let size = 0;
  function collect(file: string, tree: TsxTree, out: string) {
    if (seen.has(file)) return;
    // Hash the reviewed source before a publication name changes paths and line wrapping.
    hash.update(JSON.stringify([file, printTree(tree)]));
    active.add(file);
    seen.add(file);
    if (seen.size > MAX_FILES) throw new Error('Too many dependencies');
    const used = new Set<string>();
    walk(tree.root, (n) => {
      used.add(n.tag);
      for (const key of ['src', 'lut', 'frames', 'fontFile']) {
        const src = n.attrs[key];
        if (src === undefined) continue;
        const value = valueOf(src);
        const asset = value.kind === 'text' ? value.text.replace(/^\//, '') : '';
        const page = n.tag === 'Html' && key === 'src' && /^(?:pages|packages)\/[a-zA-Z0-9_@. /-]+\.html$/i.test(asset);
        if (!page && !/^(?:media|packages)\/[a-zA-Z0-9_@. /-]+\.(?:png|jpg|jpeg|webp|avif|gif|cube)$/i.test(asset))
          throw new Error('External resource ' + file + ' / ' + n.id + '.' + key + ' requires a project package');
        const dest = 'deps/' + asset;
        if (!assets.has(asset)) {
          const source = checkedPath(dir, asset);
          size += fs.statSync(source).size;
          if (size > MAX_BYTES || assets.size + seen.size >= MAX_FILES) throw new Error('Layer exceeds the source package limits');
          const bytes = fs.readFileSync(source);
          // Only a single portable page can run in the Marketplace's sandbox. Refuse linked assets
          // before publishing instead of displaying an incomplete page from a relocated folder.
          if (
            page &&
            (bytes.byteLength > 2 * 1024 * 1024 ||
              /(?:\b(?:src|href|poster|srcset)\s*=\s*|\burl\(\s*|@import\s+|\b(?:fetch|import)\(\s*)["']?(?!["'\s]|data:|#)[^\s"')]+/i.test(
                bytes.toString('utf8'),
              ))
          )
            throw Error('HTML must be a self-contained page up to 2 MiB: ' + asset);
          resources.set(dest, bytes);
          assets.add(asset);
        }
        n.attrs[key] = JSON.stringify('packages/' + scoped + '/' + dest);
      }
    });
    tree.tops = tree.tops.flatMap((t) => {
      if (!t.id.startsWith('import:')) return [t];
      const m = /^import\s+([\w$]+)\s+from\s+["']([^"']+)["']/.exec(t.src);
      if (!m) throw new Error('Unsupported import in ' + file);
      if (!used.has(m[1]!)) return [];
      const spec = m[2]!;
      if (!spec.startsWith('.') && !spec.startsWith('@')) throw new Error('Unresolved dependency ' + spec);
      const child = spec.startsWith('@') ? 'packages/' + spec : path.posix.normalize(path.posix.join(path.posix.dirname(file), spec));
      if (active.has(child)) throw new Error('Circular dependency ' + child);
      const dest = 'deps/' + child;
      if (!seen.has(child)) collect(child, parseTsx(read(dir, child)), dest);
      const from = path.posix.relative(path.posix.dirname(out), dest);
      return [{ ...t, src: 'import ' + m[1] + ' from ' + JSON.stringify(from.startsWith('.') ? from : './' + from) + ';' }];
    });
    const text = printTree(tree);
    size += Buffer.byteLength(text);
    if (size > MAX_BYTES) throw new Error('Layer package exceeds the source package size limit');
    files.set(out, text);
    active.delete(file);
  }
  collect(rel, top, tag + '.tsx');
  const entry = '/export/compositions/preview.tsx';
  const sources: Record<string, string> = { [entry]: componentSource('../components/' + tag + '.tsx', preview) };
  for (const [file, text] of files) sources['/export/components/' + file] = text;
  const check = await compileTsxSources(entry, sources);
  const errors = check.diagnostics.filter((d) => d.severity === 'error');
  if (errors.length || !check.composition) throw new Error('Cannot export ' + pick.element + ': ' + errors.map((d) => d.message).join('; '));
  for (const [file, bytes] of resources) hash.update(JSON.stringify([file, crypto.createHash('sha256').update(bytes).digest('hex')]));
  const revision = hash.digest('hex');
  return { top, meta, files, resources, plan: { tag, start, ...preview, layers, dependencies: [...seen].slice(1).concat([...assets]), revision } };
}

export async function layerDependencies(dir: string, pick: PickLayer) {
  return (await prepare(dir, pick)).plan;
}

export async function packLayer(ctx: Context, i: Options) {
  const { top, meta, files, resources, plan } = await prepare(ctx.project.dir, i, i.name);
  if (i.expected !== undefined && i.expected !== plan.revision) throw new Error('The layer changed. Check layer_dependencies again.');
  if ((plan.layers.length > 1 || plan.dependencies.length) && !i.expected)
    throw new Error(
      'Review layer_dependencies before including ' + [...plan.layers, ...plan.dependencies].join(', ') + '. After review pass expected ' + plan.revision,
    );
  const name = i.name ?? '@local/' + plan.tag,
    version = i.version ?? '1.0.0';
  if (!name.startsWith('@') || !NAME.test(name) || !VERSION.test(version)) throw new Error('Expected @scope/name and a semantic version');
  // Hub addresses blobs by file content. Give the placed definition its publication
  // identity so republishing the same graph cannot replace another archive's manifest.
  const placement = { ...meta.placement, package: name, version };
  top.tops.find((t) => t.id === 'export:meta')!.src = 'export const meta = ' + JSON.stringify({ ...meta, placement }) + ';';
  files.set(plan.tag + '.tsx', printTree(top));
  const tmp = path.join(ctx.outDir, 'tmp', 'layer-' + crypto.randomUUID());
  const folder = path.join(tmp, 'packages', name);
  fs.mkdirSync(tmp, { recursive: true });
  try {
    initProject('Layer', tmp);
    for (const [rel, text] of [...files, ...resources]) {
      const file = path.join(folder, rel);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, text);
    }
    const warnings: string[] = [];
    const isolated = createContext(tmp);
    const previews = i.preview === false ? undefined : await coverOf(isolated, name + '/' + plan.tag + '.tsx', warnings);
    const { bytes, manifest } = packSource(
      folder,
      { name, version, title: i.title ?? i.element, description: i.description ?? '', license: i.license, tags: i.tags },
      { previews },
    );
    readAny(bytes);
    const out = i.to ? path.resolve(ctx.project.dir, i.to) : path.join(ctx.outDir, 'packages');
    fs.mkdirSync(out, { recursive: true });
    const file = path.join(out, fileName(manifest));
    fs.writeFileSync(file, bytes);
    let clip: string | undefined;
    if (i.preview !== false) {
      try {
        // Render only the reviewed snapshot. A clip lives beside the archive, so older clients can still import it.
        const duration = Math.min(6, plan.duration);
        const source = componentSource('../packages/' + name + '/' + plan.tag + '.tsx', { duration, fps: plan.fps });
        fs.writeFileSync(path.join(tmp, 'compositions', 'preview.tsx'), source);
        const video = path.join(tmp, 'preview.mp4');
        await runOperation('render', { composition: 'preview', out: video, scale: 0.5, quality: 'draft' }, isolated);
        if (fs.statSync(video).size > 4 * 1024 * 1024) throw Error('clip exceeds 4 MiB');
        const dest = path.join(out, manifest.hash + '.mp4');
        fs.copyFileSync(video, dest);
        clip = dest;
      } catch (e) {
        warnings.push('Packed without a video preview: ' + (e as Error).message);
      } finally {
        await isolated.renderer.close();
      }
    }
    return {
      ...(clip ? { clip } : {}),
      file,
      bytes: bytes.length,
      name,
      version,
      hash: manifest.hash,
      files: Object.keys(manifest.files),
      ...plan,
      previews: Object.keys(previews ?? {}),
      warnings,
    };
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}
