// The single source of every MOGA capability. Each operation is a name, a description, a JSON Schema
// for its input and a run function. The CLI, the MCP server and the HTTP API (which the Studio uses)
// are all generated from this list, so nothing exists in the UI that an agent cannot do.
import fs from 'node:fs';
import path from 'node:path';
import Ajv from 'ajv';
import { MG, applyPatch } from './project.mjs';
import { contactSheet } from './render.mjs';

const S = {
  name: { type: 'string', pattern: '^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$' },
  composition: { type: 'string', description: 'Composition name (file in compositions/ without .json)' },
  asset: { type: 'string', description: 'Asset name (file in assets/ without .json)' },
  theme: { type: 'string', enum: ['light', 'dark'] },
  t: { type: 'number', minimum: 0, description: 'Time in seconds' },
};
const target = (i) => (i.asset ? { asset: i.asset } : { composition: i.composition });
const needTarget = (i) => {
  if (!i.asset === !i.composition) throw new Error('give exactly one of composition or asset');
};
const rel = (ctx, f) => path.relative(ctx.project.dir, f);

function keyTimes(c, per = 2) {
  const ts = [];
  for (const s of c.scenes) for (let i = 1; i <= per; i++) ts.push(+(s.start + ((s.end - s.start) * i) / per - (i === per ? 1 / c.meta.fps : 0)).toFixed(3));
  return [...new Set(ts)].sort((a, b) => a - b);
}

async function lint(ctx, i) {
  const c = ctx.project.compiled(target(i));
  let issues = MG.lintDoc(c);
  if (i.asset) issues = issues.filter((x) => !x.rule.startsWith('timeline/') && x.rule !== 'motion/dead-hold');
  if (i.render !== false) {
    const ts = c.scenes.flatMap((s) => [+((s.start + s.end) / 2).toFixed(3), +(s.end - 0.04).toFixed(3)]);
    const seen = new Set(issues.map((x) => x.rule + x.scene + x.layer));
    for (const theme of ['light', 'dark'])
      for (const x of await ctx.renderer.inspect(target(i), ts, theme)) {
        const k = x.rule + x.scene + x.layer;
        if (!seen.has(k)) {
          seen.add(k);
          issues.push({ ...x, theme });
        }
      }
  }
  if (i.asset) issues = issues.map((x) => ({ ...x, asset: i.asset }));
  return {
    target: target(i),
    errors: issues.filter((x) => x.severity === 'error').length,
    warnings: issues.filter((x) => x.severity !== 'error').length,
    issues,
  };
}

function mutateComposition(ctx, name, fn) {
  const draft = structuredClone(ctx.project.get('compositions', name));
  const next = fn(draft) || draft;
  MG.compile({ ...next, assets: ctx.project.assets() }, ctx.project.tokens()); // throws on a broken doc
  return ctx.project.put('compositions', name, next);
}
const layerIn = (doc, scene, layer) => {
  const s = doc.scenes.find((x) => x.id === scene);
  if (!s) throw new Error(`scene "${scene}" not found`);
  const l = s.layers.find((x) => x.id === layer);
  if (!l) throw new Error(`layer "${layer}" not found in scene "${scene}"`);
  return l;
};

export const OPERATIONS = [
  // ------------------------------------------------------------------ read
  {
    name: 'info',
    description: 'Project summary: name, compositions with duration, assets, token count.',
    input: { type: 'object', properties: {} },
    run: (ctx) => ({
      name: ctx.project.name,
      dir: ctx.project.dir,
      compositions: ctx.project.list('compositions').map((n) => {
        const c = ctx.project.compiled({ composition: n });
        return {
          name: n,
          title: c.meta.title || n,
          duration: MG.duration(c),
          scenes: c.scenes.length,
          openNotes: (c.doc.notes || []).filter((x) => x.status !== 'resolved').length,
        };
      }),
      assets: ctx.project.list('assets'),
      tokens: Object.keys(MG.flattenTokens(ctx.project.tokens())).length,
    }),
  },
  {
    name: 'list_assets',
    description: 'List reusable assets with their type, description and which compositions use them.',
    input: { type: 'object', properties: {} },
    run: (ctx) => {
      const uses = {};
      for (const n of ctx.project.list('compositions'))
        for (const s of ctx.project.get('compositions', n).scenes) for (const l of s.layers) if (l.use) (uses[l.use] = uses[l.use] || new Set()).add(n);
      return Object.entries(ctx.project.assets()).map(([name, a]) => ({
        name,
        type: a.type || null,
        description: a.description || '',
        usedBy: [...(uses[name] || [])],
      }));
    },
  },
  {
    name: 'get_asset',
    description: 'Read one asset definition.',
    input: { type: 'object', required: ['name'], properties: { name: S.name } },
    positional: ['name'],
    run: (ctx, i) => ctx.project.get('assets', i.name),
  },
  {
    name: 'list_compositions',
    description: 'List compositions with title, duration and open review notes.',
    input: { type: 'object', properties: {} },
    run: async (ctx) => (await OPS.info.run(ctx)).compositions,
  },
  {
    name: 'get_composition',
    description: 'Read one composition document (scenes, layers, keyframe segments, notes).',
    input: { type: 'object', required: ['name'], properties: { name: S.name } },
    positional: ['name'],
    run: (ctx, i) => ctx.project.get('compositions', i.name),
  },
  {
    name: 'list_tokens',
    description: 'List design tokens (DTCG) with resolved light/dark values. Springs include their settle time in seconds.',
    input: { type: 'object', properties: { type: { type: 'string', description: 'Filter by $type, e.g. color, spring, dimension' } } },
    positional: ['type'],
    run: (ctx, i) =>
      Object.entries(MG.flattenTokens(ctx.project.tokens()))
        .filter(([, v]) => !i.type || v.type === i.type)
        .map(([k, v]) => ({
          ref: `{${k}}`,
          type: v.type,
          value: v.value,
          dark: v.dark,
          ...(v.type === 'spring' ? { settle: MG.settleTime(v.value.stiffness, v.value.damping) } : {}),
        })),
  },
  // ------------------------------------------------------------------ write
  {
    name: 'put_asset',
    description: 'Create or replace an asset: { description, type: text|rect|image|component, props, anim[], preview? }.',
    mutates: true,
    input: { type: 'object', required: ['name', 'asset'], properties: { name: S.name, asset: { type: 'object' } } },
    positional: ['name'],
    run: (ctx, i) => {
      MG.compile({ scenes: [{ id: 'x', start: 0, end: 1, layers: [{ id: 'a', use: i.name }] }], assets: { [i.name]: i.asset } }, ctx.project.tokens());
      return ctx.project.put('assets', i.name, i.asset);
    },
  },
  {
    name: 'put_composition',
    description: 'Create or replace a whole composition document.',
    mutates: true,
    input: { type: 'object', required: ['name', 'composition'], properties: { name: S.name, composition: { type: 'object', required: ['scenes'] } } },
    positional: ['name'],
    run: (ctx, i) => mutateComposition(ctx, i.name, () => i.composition),
  },
  {
    name: 'patch_composition',
    description: 'Apply an RFC 6902 JSON Patch (add, replace, remove, test) to a composition. The precise, reviewable way to edit anything.',
    mutates: true,
    input: {
      type: 'object',
      required: ['name', 'patch'],
      properties: {
        name: S.name,
        patch: {
          type: 'array',
          items: {
            type: 'object',
            required: ['op', 'path'],
            properties: { op: { enum: ['add', 'replace', 'remove', 'test'] }, path: { type: 'string' }, value: {} },
          },
        },
      },
    },
    positional: ['name'],
    run: (ctx, i) => mutateComposition(ctx, i.name, (d) => applyPatch(d, i.patch)),
  },
  {
    name: 'set_props',
    description: 'Set static props on a layer (merged over its asset). Values may be token refs like "{color.primary}".',
    mutates: true,
    input: {
      type: 'object',
      required: ['composition', 'scene', 'layer', 'props'],
      properties: { composition: S.composition, scene: { type: 'string' }, layer: { type: 'string' }, props: { type: 'object' } },
    },
    run: (ctx, i) =>
      mutateComposition(ctx, i.composition, (d) => {
        const l = layerIn(d, i.scene, i.layer);
        l.props = { ...l.props, ...i.props };
      }),
  },
  {
    name: 'set_keyframe',
    description:
      'Add a keyframe segment to a layer, or update the one with the same prop and index. "at" is seconds from the scene start; ease must be a {motion.spring.*} token.',
    mutates: true,
    input: {
      type: 'object',
      required: ['composition', 'scene', 'layer', 'prop', 'to', 'at'],
      properties: {
        composition: S.composition,
        scene: { type: 'string' },
        layer: { type: 'string' },
        prop: { type: 'string' },
        from: {},
        to: {},
        at: { type: 'number', minimum: 0 },
        ease: { type: 'string', default: '{motion.spring.spatial.default}' },
        index: { type: 'integer', minimum: 0, description: 'Update this segment (index in layer.anim) instead of adding one' },
      },
    },
    run: (ctx, i) =>
      mutateComposition(ctx, i.composition, (d) => {
        const l = layerIn(d, i.scene, i.layer);
        l.anim = l.anim || [];
        const seg = { prop: i.prop, ...(i.from !== undefined ? { from: i.from } : {}), to: i.to, at: i.at, ease: i.ease || '{motion.spring.spatial.default}' };
        if (i.index !== undefined) {
          if (!l.anim[i.index]) throw new Error(`no segment ${i.index} on ${i.layer}`);
          l.anim[i.index] = seg;
        } else l.anim.push(seg);
      }),
  },
  // ------------------------------------------------------------------ review (HITL)
  {
    name: 'list_notes',
    description: 'Review notes on a composition, anchored to a time and optionally a layer.',
    input: { type: 'object', required: ['composition'], properties: { composition: S.composition, status: { enum: ['open', 'resolved'] } } },
    positional: ['composition'],
    run: (ctx, i) => (ctx.project.get('compositions', i.composition).notes || []).filter((n) => !i.status || (n.status || 'open') === i.status),
  },
  {
    name: 'add_note',
    description: 'Leave a review note at a moment (and optionally a layer). Humans and judges both write here; agents read open notes and fix them.',
    mutates: true,
    input: {
      type: 'object',
      required: ['composition', 't', 'text'],
      properties: {
        composition: S.composition,
        t: S.t,
        text: { type: 'string', minLength: 1 },
        scene: { type: 'string' },
        layer: { type: 'string' },
        author: { type: 'string', default: 'human' },
      },
    },
    run: (ctx, i) => {
      let note;
      mutateComposition(ctx, i.composition, (d) => {
        const c = MG.compile({ ...d, assets: ctx.project.assets() }, ctx.project.tokens());
        const scene = i.scene || (c.scenes.find((s) => i.t >= s.start && i.t < s.end) || c.scenes.at(-1)).id;
        note = {
          id: 'n' + Date.now().toString(36),
          t: +i.t.toFixed(3),
          scene,
          ...(i.layer ? { layer: i.layer } : {}),
          text: i.text,
          author: i.author || 'human',
          status: 'open',
        };
        d.notes = [...(d.notes || []), note];
      });
      return note;
    },
  },
  {
    name: 'resolve_note',
    description: 'Mark a review note resolved, with what was changed.',
    mutates: true,
    input: {
      type: 'object',
      required: ['composition', 'id'],
      properties: { composition: S.composition, id: { type: 'string' }, resolution: { type: 'string' } },
    },
    run: (ctx, i) => {
      let note;
      mutateComposition(ctx, i.composition, (d) => {
        note = (d.notes || []).find((n) => n.id === i.id);
        if (!note) throw new Error(`note ${i.id} not found`);
        Object.assign(note, { status: 'resolved', ...(i.resolution ? { resolution: i.resolution } : {}) });
      });
      return note;
    },
  },
  // ------------------------------------------------------------------ check & render
  {
    name: 'lint',
    description:
      'Scene lint for a composition or an asset: data rules (tokens, timeline, beat grid, springs settling, dead holds, reading time) and, unless render=false, render rules in light and dark (safe area, overflow, overlap, contrast). Every issue carries a fix hint.',
    input: { type: 'object', properties: { composition: S.composition, asset: S.asset, render: { type: 'boolean', default: true } } },
    positional: ['composition'],
    run: (ctx, i) => {
      needTarget(i);
      return lint(ctx, i);
    },
  },
  {
    name: 'still',
    description: 'Render PNG frames of a composition or asset at the given times (headless).',
    input: {
      type: 'object',
      required: ['t'],
      properties: { composition: S.composition, asset: S.asset, t: { type: 'array', items: S.t, minItems: 1 }, theme: S.theme },
    },
    positional: ['composition', 't'],
    image: true,
    run: async (ctx, i) => {
      needTarget(i);
      const dir = path.join(ctx.outDir, 'stills', i.asset || i.composition);
      const files = await ctx.renderer.stills(target(i), i.t, { theme: i.theme, outDir: dir });
      return files.map((f) => ({ t: f.t, file: rel(ctx, f.file) }));
    },
  },
  {
    name: 'sheet',
    description: 'Contact sheet (PNG grid) of a composition: several frames per scene, labelled with their time.',
    input: {
      type: 'object',
      required: ['composition'],
      properties: { composition: S.composition, theme: S.theme, perScene: { type: 'integer', minimum: 1, maximum: 6, default: 3 } },
    },
    positional: ['composition'],
    image: true,
    run: async (ctx, i) => {
      const c = ctx.project.compiled(target(i));
      const files = await ctx.renderer.stills(target(i), keyTimes(c, i.perScene || 3), { theme: i.theme, outDir: path.join(ctx.outDir, 'tmp', i.composition) });
      const out = contactSheet(files, path.join(ctx.outDir, `${i.composition}-sheet${i.theme ? '-' + i.theme : ''}.png`));
      return { file: rel(ctx, out) };
    },
  },
  {
    name: 'render',
    description: 'Render a composition to MP4 (H.264, frame-exact, parallel workers).',
    input: {
      type: 'object',
      required: ['composition'],
      properties: { composition: S.composition, theme: S.theme, workers: { type: 'integer', minimum: 1, maximum: 8, default: 3 }, out: { type: 'string' } },
    },
    positional: ['composition'],
    run: async (ctx, i) => {
      const out = path.resolve(ctx.project.dir, i.out || path.join(ctx.outDir, `${i.composition}${i.theme ? '-' + i.theme : ''}.mp4`));
      const r = await ctx.renderer.video(target(i), { out, workers: i.workers || 3, theme: i.theme });
      return { ...r, out: rel(ctx, r.out) };
    },
  },
  {
    name: 'ci',
    description:
      'Project CI: lint every composition and asset (render rules, light + dark), render key frames and compare with golden frames, write contact sheets and out/ci/report.json. update=true rewrites the goldens.',
    input: { type: 'object', properties: { update: { type: 'boolean', default: false }, composition: S.composition } },
    run: async (ctx, i) => {
      const { PNG } = await import('pngjs');
      const pixelmatch = (await import('pixelmatch')).default;
      const ciDir = path.join(ctx.outDir, 'ci');
      fs.rmSync(ciDir, { recursive: true, force: true });
      const targets = [
        ...ctx.project
          .list('compositions')
          .filter((n) => !i.composition || n === i.composition)
          .map((n) => ({ composition: n })),
        ...(i.composition ? [] : ctx.project.list('assets').map((n) => ({ asset: n }))),
      ];
      const results = [];
      for (const tg of targets) {
        const key = tg.asset ? `assets/${tg.asset}` : tg.composition;
        const l = await lint(ctx, { ...tg, render: true });
        const c = ctx.project.compiled(tg);
        const times = tg.asset ? [+(MG.duration(c) - 1 / 30).toFixed(3)] : keyTimes(c, 2);
        const diffs = [];
        const sheets = [];
        for (const theme of ['light', 'dark']) {
          const files = await ctx.renderer.stills(tg, times, { theme, outDir: path.join(ciDir, 'frames', key) });
          for (const f of files) {
            const g = path.join(ctx.project.dir, 'golden', key, path.basename(f.file));
            if (i.update || !fs.existsSync(g)) {
              fs.mkdirSync(path.dirname(g), { recursive: true });
              fs.copyFileSync(f.file, g);
              continue;
            }
            const A = PNG.sync.read(fs.readFileSync(g)),
              B = PNG.sync.read(fs.readFileSync(f.file));
            const D = new PNG({ width: A.width, height: A.height });
            const n =
              A.width === B.width && A.height === B.height ? pixelmatch(A.data, B.data, D.data, A.width, A.height, { threshold: 0.1 }) : A.width * A.height;
            const ratio = n / (A.width * A.height);
            if (ratio > 0.001) {
              const df = path.join(ciDir, 'diff', key, path.basename(f.file));
              fs.mkdirSync(path.dirname(df), { recursive: true });
              fs.writeFileSync(df, PNG.sync.write(D));
              diffs.push({ t: f.t, theme, ratio: +ratio.toFixed(4), diff: rel(ctx, df) });
            }
          }
          if (!tg.asset) sheets.push(rel(ctx, contactSheet(files, path.join(ciDir, `${tg.composition}-sheet-${theme}.png`))));
        }
        results.push({
          target: tg,
          errors: l.errors,
          warnings: l.warnings,
          issues: l.issues,
          visualDiffs: diffs,
          sheets,
          openNotes: tg.composition ? (ctx.project.get('compositions', tg.composition).notes || []).filter((n) => n.status !== 'resolved') : [],
        });
      }
      const failed = results.filter((r) => r.errors || r.visualDiffs.length);
      const report = { verdict: failed.length ? 'fail' : 'pass', review: results.some((r) => r.openNotes.length) ? 'open-notes' : 'ready-for-human', results };
      fs.mkdirSync(ciDir, { recursive: true });
      fs.writeFileSync(path.join(ciDir, 'report.json'), JSON.stringify(report, null, 2));
      return {
        verdict: report.verdict,
        review: report.review,
        report: rel(ctx, path.join(ciDir, 'report.json')),
        summary: results.map((r) => ({
          target: r.target.asset ? 'asset ' + r.target.asset : r.target.composition,
          errors: r.errors,
          warnings: r.warnings,
          visualDiffs: r.visualDiffs.length,
        })),
      };
    },
  },
];

export const OPS = Object.fromEntries(OPERATIONS.map((o) => [o.name, o]));

const ajv = new Ajv({ allErrors: true, useDefaults: true, strict: false });
for (const o of OPERATIONS) o.validate = ajv.compile(o.input);

export const registry = {
  operations: OPERATIONS,
  describe: () => OPERATIONS.map((o) => ({ name: o.name, description: o.description, mutates: !!o.mutates, input: o.input })),
  async run(name, input, ctx) {
    const op = OPS[name];
    if (!op) throw new Error(`unknown operation "${name}". Run "moga help" to list them.`);
    const i = structuredClone(input || {});
    if (!op.validate(i)) throw new Error(`invalid input for ${name}: ${ajv.errorsText(op.validate.errors)}`);
    const result = await op.run(ctx, i);
    if (op.mutates && ctx.onChange) ctx.onChange({ op: name, input: i });
    return result;
  },
};
