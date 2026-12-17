import path from 'node:path';
import { Ajv } from 'ajv';
import { findElement } from '../../core/tsx-attr.ts';
import { importedTags, printTree } from '../../core/tsx-tree.ts';
import { windowOf } from '../../core/tsx-time.ts';
import { valueOf } from '../../core/tsx-values.ts';
import { sourceFiles } from '../engine-preview.ts';
import { compileTsxSources } from '../tsx-compile.ts';
import { metaOf, withMeta } from '../tsx-meta.ts';
import { readTsx } from '../tsx-nodes.ts';
import { parseTsx } from '../tsx-parse.ts';
import { writeFileAtomic } from '../write-atomic.ts';
import { digest, keysDigest, units, type Script, type Candidate, type Job } from '../key-script.ts';
import type { Operation, In } from '../operation.ts';

const id = { type: 'string', pattern: '^[a-zA-Z0-9_-]{1,64}$' };
const params = { type: 'object', maxProperties: 32, propertyNames: { pattern: '^[a-zA-Z][a-zA-Z0-9_]{0,63}$' }, additionalProperties: { type: 'number' } };
const number = { type: 'number', minimum: 0 };
const sha = { type: 'string', pattern: '^[0-9a-f]{64}$' };
const output = {
  type: 'object',
  required: ['expr', 'tolerance'],
  additionalProperties: false,
  properties: { expr: { type: 'string', minLength: 1, maxLength: 4096 }, tolerance: number },
};
const scriptSchema = {
  type: 'object',
  required: ['id', 'version', 'element', 'from', 'to', 'params', 'outputs'],
  additionalProperties: false,
  properties: {
    id,
    version: { const: 1 },
    element: { type: 'string', minLength: 1, maxLength: 512 },
    from: number,
    to: number,
    params,
    outputs: { type: 'object', minProperties: 1, propertyNames: { enum: Object.keys(units) }, additionalProperties: output },
  },
};
const saved = new Ajv().compile<Script[]>({
  type: 'array',
  maxItems: 128,
  items: {
    ...scriptSchema,
    properties: {
      ...scriptSchema.properties,
      lastApplied: {
        type: 'object',
        required: ['input', 'target', 'outputs'],
        additionalProperties: false,
        properties: {
          input: sha,
          target: sha,
          outputs: {
            type: 'object',
            propertyNames: { enum: Object.keys(units) },
            additionalProperties: {
              type: 'object',
              required: ['base', 'digest'],
              additionalProperties: false,
              properties: { base: { type: 'number' }, digest: sha },
            },
          },
        },
      },
    },
  },
});

async function candidate(job: Job): Promise<Candidate> {
  const { Worker } = process.getBuiltinModule('node:worker_threads');
  const file = import.meta.url.endsWith('.ts') ? '../key-script-worker.ts' : './key-script-worker.js';
  const worker = new Worker(new URL(file, import.meta.url), {
    workerData: job,
    execArgv: [],
    resourceLimits: { maxOldGenerationSizeMb: 64, maxYoungGenerationSizeMb: 16 },
  });
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await new Promise<Candidate>((resolve, reject) => {
      timer = setTimeout(() => reject(Error('Key script exceeded 5 seconds')), 5000);
      worker.once('message', resolve);
      worker.once('error', reject);
      worker.once('exit', () => reject(Error('Key script stopped before verification')));
    });
  } finally {
    clearTimeout(timer);
    await worker.terminate();
  }
}

async function plan(dir: string, i: In) {
  const { tree, text, path: rel } = readTsx(dir, i.path);
  const file = path.join(dir, rel);
  const pin = sourceFiles(file);
  if (pin.files[pin.entry] !== text) throw Error('Composition changed while reading');
  const version = digest(pin);
  const { keyScripts: scripts = [] } = metaOf(tree);
  if (!saved(scripts) || new Set(scripts.map((s) => s.id)).size !== scripts.length) throw Error('Invalid or duplicate meta.keyScripts');
  if (Boolean(i.script) === Boolean(i.id)) throw Error('Pass one script or saved id');
  const name = i.id ?? i.script.id;
  const prior = scripts.find((s) => s.id === name);
  if (!prior && !i.script) throw Error('Unknown key script ' + name);
  // Bind both ends of the preview. Retrying the exact same request on the result is a no-op.
  const revision = (snapshot: string) => digest([snapshot, i.script ?? i.id, i.params, !!i.detach]);
  const current = revision(version);
  const apply = i.mode === 'apply';
  const stale = () => Error('Composition or inputs changed. Preview again.');
  if (apply && !i.before?.startsWith(current + '.') && !i.before?.endsWith('.' + current)) throw stale();
  function finish(changed: string, report: object) {
    const next = changed === text ? current : revision(digest({ ...pin, files: { ...pin.files, [pin.entry]: changed } }));
    const before = current + '.' + next;
    if (apply && i.before !== before && !(changed === text && i.before.endsWith('.' + current))) throw stale();
    if (changed !== text) parseTsx(changed);
    return {
      report: { id: name, before, conflicts: [], ...report },
      write() {
        if (digest(sourceFiles(file)) !== version) throw Error('Composition changed during verification. Preview again.');
        if (changed !== text) writeFileAtomic(file, changed);
      },
    };
  }
  if (i.detach) {
    if (!prior || i.script || i.params) throw Error('Detach with the saved id alone');
    const rest = scripts.filter((s) => s !== prior);
    return finish(printTree(withMeta(tree, { keyScripts: rest.length ? rest : undefined })), { detached: name });
  }
  const { lastApplied, ...source } = prior ?? {};
  const script: Script = { ...(i.script ?? source) };
  for (const key of Object.keys(i.params ?? {})) if (!Object.hasOwn(script.params, key)) throw Error('Unknown parameter ' + key);
  script.params = { ...script.params, ...i.params };
  if (!saved([script]) || Buffer.byteLength(JSON.stringify(script)) > 65536 || Object.values(script.params).some((v) => !Number.isFinite(v)))
    throw Error('Invalid script or parameters');
  const { element, outputs } = script;
  const hit = findElement(tree, element);
  if ('why' in hit) throw Error(hit.why);
  const layer = tree.root[0].children.find((el) => el.id === hit.path[1]);
  if (
    tree.root[0].tag !== 'Composition' ||
    hit.path.join('/') !== element ||
    !layer ||
    !(hit.path.length === 2 || (hit.path.length === 3 && layer.tag === 'Layer')) ||
    hit.path.some((id) => id.includes('/')) ||
    importedTags(tree).has(hit.el.tag)
  )
    throw Error('Choose a full path to a layer or one of its own nodes');
  if (
    [layer, hit.el].some((el) => ['time', 'fps', 'speed', 'offset'].some((k) => el.attrs[k] !== undefined)) ||
    (hit.path.length === 3 && hit.el.attrs.start !== undefined)
  )
    throw Error('Cannot generate on a remapped clock');
  const span = windowOf(tree, hit.path);
  if ('why' in span) throw Error(span.why);
  const { composition, diagnostics } = await compileTsxSources(pin.entry, pin.files);
  const issue = diagnostics.find((d) => d.severity === 'error');
  if (issue || !composition) throw Error(issue?.message ?? 'Cannot compile composition');
  const { fps } = composition;
  const frames = Math.ceil((span.end - span.start) * fps - 1e-9);
  const from = Math.round(script.from * fps),
    to = Math.round(script.to * fps);
  const attrs = Object.keys(outputs).sort();
  if (from >= to || to > frames || !Number.isSafeInteger(frames) || frames * attrs.length > 36000)
    throw Error('Choose a nonempty local range within the element and at most 36000 values to verify');
  const target = digest([element, hit.el.tag, attrs, from, to, fps]);
  const input = digest([script, fps, span.start, frames, 1]);
  const conflicts: string[] = [];
  if (lastApplied && (lastApplied.target !== target || Object.keys(lastApplied.outputs).sort().join() !== attrs.join()))
    conflicts.push('Target or frame range changed');
  const base: Record<string, number> = {};
  for (const attr of attrs) {
    const owner = scripts.find((s) => s.id !== name && s.element === element && Object.hasOwn(s.outputs, attr));
    if (owner) conflicts.push(attr + ' belongs to ' + owner.id);
    const src = hit.el.attrs[attr];
    const previous = lastApplied?.outputs[attr];
    if (!src || (['x', 'y'].includes(attr) && hit.el.attrs.position)) {
      if (!previous) throw Error('Choose an existing numeric attribute: ' + attr);
      conflicts.push(attr + ' was removed or redirected');
      continue;
    }
    const v = valueOf(src);
    if (previous) {
      if (v.kind !== 'keys' || !v.numeric || keysDigest(src) !== previous.digest) conflicts.push(attr + ' was edited');
      base[attr] = previous.base;
    } else if (v.kind === 'number' && Number.isFinite(v.n)) base[attr] = v.n;
    else conflicts.push(attr + ' is already animated or computed');
  }
  const summary = { fps, frames: { from, to }, element };
  if (conflicts.length) {
    if (apply) throw Error(conflicts.join('; '));
    return finish(text, { ...summary, conflicts, targets: [] });
  }
  if (!prior) scripts.push(script);
  if (scripts.length > 128) throw Error('At most 128 key scripts per composition');
  const result = await candidate({ ...pin, tree, script, scripts, fps, start: span.start, frames, from, to, target, input, base });
  return finish(result.text, { ...summary, targets: result.targets, changed: result.text !== text });
}

export const KEYS_FROM_SCRIPT: Operation = {
  name: 'keys_from_script',
  fr: 'FR1.1',
  mutates: true,
  destructive: true,
  preview: (i) => i.mode !== 'apply',
  description:
    'Preview editable numeric keys on one TSX element over local seconds [from,to). Pass a version 1 script or a saved id and optional params. Use tolerance 0 for per-frame holds. Repeat with mode apply and before. With id and detach, keep the keys and remove the source.',
  positional: ['path'],
  input: {
    type: 'object',
    required: ['path'],
    properties: {
      path: { type: 'string' },
      id,
      script: scriptSchema,
      params,
      detach: { type: 'boolean' },
      mode: { enum: ['preview', 'apply'] },
      before: { type: 'string', pattern: '^[a-f0-9]{64}[.][a-f0-9]{64}$' },
    },
  },
  prepare(ctx, i) {
    if (ctx.by || (ctx.surface && ctx.surface !== 'cli')) throw Error('Key scripts are available only in the local CLI');
    return plan(ctx.project.dir, i);
  },
  run(_, i, prepared: Awaited<ReturnType<typeof plan>>) {
    if (i.mode === 'apply') prepared.write();
    return prepared.report;
  },
};
