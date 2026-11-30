// The single source of every MOGA capability. Each operation is a name, a description, a JSON Schema
// for its input and a run function. The CLI, the MCP server and the HTTP API (which the Studio uses)
// are all generated from this list, so nothing exists in the UI that an agent cannot do.
// Every operation names the functional requirement it serves (`fr`, see design/axioms.json).
import path from 'node:path';
import { Ajv, type ValidateFunction } from 'ajv';
import { MG, applyPatch, type Target } from './project.ts';
import { contactSheet, type Progress } from './render.ts';
import { check as lint, ci, keyFrames } from './verify.ts';
import { layerMoves } from '../core/lint.ts';
import { listStyles, checkRule, writeRule } from './taste.ts';
import { casesOf, distill, features, regressions, type Case } from '../core/taste-rules.ts';
import { judge } from './judge.ts';
import { compareSeries, imageFrames, measure, videoFrames, type Region } from './compare.ts';
import type { Context } from './context.ts';
import type { Doc, Layer, Note } from '../core/types.ts';
import { collectText, type Where } from '../core/i18n.ts';

// Inputs are checked against each operation's JSON Schema before run() sees them.
export type In = Record<string, any>;
export type Operation = {
  name: string;
  fr: string;
  description: string;
  input: { type: 'object'; required?: string[]; properties: Record<string, unknown> };
  positional?: string[];
  image?: boolean;
  mutates?: boolean;
  run: (ctx: Context, i: In) => unknown;
  validate?: ValidateFunction;
};

// every good and bad case in the project, measured
function allCases(ctx: Context): Case[] {
  return ctx.project.list('compositions').flatMap((n) => casesOf(ctx.project.compiled({ composition: n }), n, ctx.project.get('compositions', n).notes || []));
}

const S = {
  name: { type: 'string', pattern: '^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$' },
  composition: { type: 'string', description: 'Composition name (file in compositions/ without .json)' },
  asset: { type: 'string', description: 'Asset name (file in assets/ without .json)' },
  theme: { type: 'string', enum: ['light', 'dark'] },
  t: { type: 'number', minimum: 0, description: 'Time in seconds' },
  time: {
    type: ['number', 'string'],
    minimum: 0,
    pattern: '^\\s*\\d+(\\.\\d+)?\\s*[fbs]?\\s*$',
    description: 'Seconds (2.5), frames ("75f") or beats ("4b", needs meta.bpm). Snapped to a whole frame.',
  },
  scene: { type: 'string', description: 'Scene id: limit to that scene' },
  lang: {
    type: 'string',
    pattern: '^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$',
    description: 'Language to show (e.g. en). Default: the source language the documents are written in; others come from locales/<lang>.json',
  },
  background: {
    type: 'boolean',
    default: false,
    description: 'Return a job at once and render in the background (MCP and HTTP only); follow it with jobs, stop it with cancel',
  },
};
// The command line waits for every render: its process ends with the command.
const background = (ctx: Context, i: In) => !!i.background && ctx.surface !== undefined && ctx.surface !== 'cli';
const target = (i: In): Target => ({ ...(i.asset ? { asset: i.asset } : { composition: i.composition }), ...(i.lang ? { lang: i.lang } : {}) });
const langSuffix = (i: In) => (i.lang ? '-' + i.lang : '');
const needTarget = (i: In) => {
  if (!i.asset === !i.composition) throw new Error('give exactly one of composition or asset');
};
const rel = (ctx: Context, f: string) => path.relative(ctx.project.dir, f);
const range = (ctx: Context, i: In) => MG.frameRange(ctx.project.compiled(target(i)), { scene: i.scene, from: i.from, to: i.to });
const toFrame = (ctx: Context, i: In, t: number | string) => {
  const c = ctx.project.compiled(target(i));
  return Math.min(c.frames - 1, Math.round(MG.toFrames(t, c.meta.fps, c.meta.bpm)));
};

function mutateComposition(ctx: Context, name: string, fn: (d: Doc) => Doc | void): Doc {
  const draft = structuredClone(ctx.project.get('compositions', name));
  const next = fn(draft) || draft;
  MG.compile({ ...next, assets: ctx.project.assets() }, ctx.project.tokens()); // throws on a broken doc
  return ctx.project.put('compositions', name, next);
}
const layerIn = (doc: Doc, scene: string, layer: string): Layer => {
  const s = (doc.scenes || []).find((x) => x.id === scene);
  if (!s) throw new Error(`scene "${scene}" not found`);
  const l = (s.layers || []).find((x) => x.id === layer);
  if (!l) throw new Error(`layer "${layer}" not found in scene "${scene}"`);
  return l;
};

export const OPERATIONS: Operation[] = [
  // ------------------------------------------------------------------ read
  {
    name: 'info',
    fr: 'FR1',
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
      langs: ctx.project.langs(),
      tokens: Object.keys(MG.flattenTokens(ctx.project.tokens())).length,
    }),
  },
  {
    name: 'list_assets',
    fr: 'FR1',
    description: 'List reusable assets with their type, description and which compositions use them.',
    input: { type: 'object', properties: {} },
    run: (ctx) => {
      const uses: Record<string, Set<string>> = {};
      for (const n of ctx.project.list('compositions'))
        for (const s of ctx.project.get('compositions', n).scenes || [])
          for (const l of s.layers || []) if (l.use) (uses[l.use] = uses[l.use] || new Set()).add(n);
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
    fr: 'FR1',
    description: 'Read one asset definition.',
    input: { type: 'object', required: ['name'], properties: { name: S.name } },
    positional: ['name'],
    run: (ctx, i) => ctx.project.get('assets', i.name),
  },
  {
    name: 'list_compositions',
    fr: 'FR1',
    description: 'List compositions with title, duration and open review notes.',
    input: { type: 'object', properties: {} },
    run: async (ctx) => ((await OPS.info.run(ctx, {})) as { compositions: unknown[] }).compositions,
  },
  {
    name: 'get_composition',
    fr: 'FR1',
    description: 'Read one composition document (scenes, layers, keyframe segments, notes).',
    input: { type: 'object', required: ['name'], properties: { name: S.name } },
    positional: ['name'],
    run: (ctx, i) => ctx.project.get('compositions', i.name),
  },
  {
    name: 'list_tokens',
    fr: 'FR1',
    description:
      'List design tokens (DTCG: the m3e-kit set plus MOGA video additions) with resolved light/dark values for a colour scheme (meta.seed / meta.variant). Springs include their settle time in seconds.',
    input: {
      type: 'object',
      properties: {
        type: { type: 'string', description: 'Filter by $type, e.g. color, spring, dimension' },
        seed: { type: 'string', description: 'Colour seed, e.g. classic-blue, mist-purple, forest-green, warm-amber (default classic-blue)' },
        variant: { type: 'string', description: 'Scheme variant: tonal-spot, vibrant, expressive, fidelity (default tonal-spot)' },
      },
    },
    positional: ['type'],
    run: (ctx, i) =>
      Object.entries(MG.flattenTokens(ctx.project.tokens(), { seed: i.seed, variant: i.variant }))
        .filter(([, v]) => !i.type || v.type === i.type)
        .map(([k, v]) => ({
          ref: `{${k}}`,
          type: v.type,
          value: v.value,
          dark: v.dark,
          ...(v.type === 'spring' ? { settle: MG.settleTime(v.value.stiffness, v.value.damping) } : {}),
        })),
  },
  {
    name: 'list_components',
    fr: 'FR1',
    description:
      'List the M3 Expressive components a "component" layer can use (props.tag), with their animatable props. Give a tag for its full prop schema; set props through attrs{} or "attr:<prop>" and keyframe "attr:<prop>".',
    input: { type: 'object', properties: { tag: { type: 'string', description: 'e.g. m3e-button' } } },
    positional: ['tag'],
    run: (ctx, i) => {
      const all = ctx.project.components();
      if (i.tag) {
        if (!all[i.tag]) throw new Error(`unknown component "${i.tag}"`);
        return { tag: i.tag, ...all[i.tag] };
      }
      return Object.entries(all).map(([tag, s]) => ({
        tag,
        title: s.title,
        description: s.description,
        animatable: Object.entries(s.properties)
          .filter(([, p]) => p['x-m3e-animatable'])
          .map(([k]) => k),
      }));
    },
  },
  // ------------------------------------------------------------------ write
  {
    name: 'taste',
    fr: 'FR1',
    description:
      "The project's taste: the style package TASTE.md extends (name, version, hash), the colour scheme, motion presets and limits, maxHold, and the prose of the style and of TASTE.md. Diagnostics list anything in STYLE.md or TASTE.md that was ignored. TASTE.md is edited by hand; this only reads it.",
    input: { type: 'object', properties: {} },
    run: (ctx) => {
      const t = ctx.project.taste();
      return {
        ...t,
        file: t.file && rel(ctx, t.file),
        motion: Object.fromEntries(Object.entries(t.motion).map(([k, p]) => [k, { role: p.role, description: p.description }])),
      };
    },
  },
  {
    name: 'list_styles',
    fr: 'FR1',
    description: 'Style packages a TASTE.md can extend ("extends: <name>@<hash prefix>"): the project\'s own (styles/<name>/STYLE.md) and the built-ins.',
    input: { type: 'object', properties: {} },
    run: (ctx) => listStyles(ctx.project.dir).map((s) => ({ ...s, hash: s.hash.slice(0, 12), dir: undefined })),
  },
  {
    name: 'list_motion',
    fr: 'FR1',
    description:
      'Motion presets of the project (style + TASTE.md): role, description and each step with its spring measured (stiffness, damping, overshoot, settle seconds, peak speed per unit of travel). Layers use them with motion: [{ use, at, by }].',
    input: { type: 'object', properties: { role: { type: 'string', enum: ['enter', 'exit', 'emphasis', 'hold', 'progress'] } } },
    positional: ['role'],
    run: (ctx, i) => {
      const t = ctx.project.taste();
      const tokens = MG.flattenTokens(ctx.project.tokens());
      return Object.entries(t.motion)
        .filter(([, p]) => !i.role || p.role === i.role)
        .map(([name, p]) => ({
          name,
          role: p.role,
          description: p.description,
          steps: p.steps.map((st) => {
            const e = MG.easeSpec(st, tokens);
            const k = e && MG.curveStats(e);
            return {
              ...st,
              ...(e?.kind === 'spring' ? { stiffness: e.k, damping: e.z } : e?.kind === 'bezier' ? { bezier: e.p, dur: e.d } : {}),
              ...(k ? { overshoot: k.overshoot, settle: k.settle, peak: k.peak } : { unresolved: true }),
            };
          }),
        }));
    },
  },
  {
    name: 'put_asset',
    fr: 'FR1',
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
    fr: 'FR1',
    description: 'Create or replace a whole composition document.',
    mutates: true,
    input: { type: 'object', required: ['name', 'composition'], properties: { name: S.name, composition: { type: 'object', required: ['scenes'] } } },
    positional: ['name'],
    run: (ctx, i) => mutateComposition(ctx, i.name, () => i.composition),
  },
  {
    name: 'patch_composition',
    fr: 'FR1',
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
    fr: 'FR1',
    description: 'Set static props on a layer (merged over its asset). Values may be token refs like "{md.sys.color.primary}".',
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
    fr: 'FR1',
    description:
      'Add a keyframe segment to a layer, or update the one with the same prop and index. "at" is the time from the scene start: seconds, "12f" or "1b"; it snaps to a whole frame. ease must be a {md.sys.motion.spring.*} token.',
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
        at: S.time,
        ease: { type: 'string', default: '{md.sys.motion.spring.standard.spatial.default}' },
        index: { type: 'integer', minimum: 0, description: 'Update this segment (index in layer.anim) instead of adding one' },
      },
    },
    run: (ctx, i) =>
      mutateComposition(ctx, i.composition, (d) => {
        const l = layerIn(d, i.scene, i.layer);
        l.anim = l.anim || [];
        const seg = {
          prop: i.prop,
          ...(i.from !== undefined ? { from: i.from } : {}),
          to: i.to,
          at: i.at,
          ease: i.ease || '{md.sys.motion.spring.standard.spatial.default}',
        };
        if (i.index !== undefined) {
          if (!l.anim[i.index]) throw new Error(`no segment ${i.index} on ${i.layer}`);
          l.anim[i.index] = seg;
        } else l.anim.push(seg);
      }),
  },
  // ------------------------------------------------------------------ review (HITL)
  {
    name: 'set_motion',
    fr: 'FR1',
    description:
      "Set a layer's motion presets: motion: [{ use, at, by? }] (use: a preset from list_motion; at: from the scene start, seconds, \"12f\" or \"1b\"; by: how far, replacing the preset's relative distance). It replaces the layer's list, and the asset's; [] means no preset motion, null goes back to the asset's.",
    mutates: true,
    input: {
      type: 'object',
      required: ['composition', 'scene', 'layer', 'motion'],
      properties: {
        composition: S.composition,
        scene: { type: 'string' },
        layer: { type: 'string' },
        motion: {
          type: ['array', 'null'],
          items: {
            type: 'object',
            required: ['use'],
            properties: { use: { type: 'string' }, at: S.time, by: { type: 'number' } },
            additionalProperties: false,
          },
        },
      },
    },
    run: (ctx, i) =>
      mutateComposition(ctx, i.composition, (d) => {
        const l = layerIn(d, i.scene, i.layer);
        if (i.motion === null) delete l.motion;
        else l.motion = i.motion;
      }),
  },
  {
    name: 'list_notes',
    fr: 'FR7',
    description: 'Review notes on a composition, anchored to a time and optionally a layer.',
    input: { type: 'object', required: ['composition'], properties: { composition: S.composition, status: { enum: ['open', 'resolved'] } } },
    positional: ['composition'],
    run: (ctx, i) => (ctx.project.get('compositions', i.composition).notes || []).filter((n) => !i.status || (n.status || 'open') === i.status),
  },
  {
    name: 'add_note',
    fr: 'FR7',
    description:
      'Leave a review note at a moment (and optionally a layer). Humans and judges both write here; agents read open notes and fix them. verdict "good" or "bad" makes the note a case of the person\'s taste: distill turns good and bad cases into rules.',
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
        verdict: { enum: ['good', 'bad'], description: 'good: keep doing this; bad: never again' },
        tags: { type: 'array', items: { type: 'string' } },
      },
    },
    run: (ctx, i) => {
      let note: Note | undefined;
      mutateComposition(ctx, i.composition, (d) => {
        const c = MG.compile({ ...d, assets: ctx.project.assets() }, ctx.project.tokens());
        const scene = i.scene || (c.scenes.find((s) => i.t >= s.start && i.t < s.end) || c.scenes[c.scenes.length - 1]).id;
        note = {
          id: 'n' + Date.now().toString(36),
          t: +i.t.toFixed(3),
          scene,
          ...(i.layer ? { layer: i.layer } : {}),
          text: i.text,
          author: i.author || 'human',
          status: 'open',
          ...(i.verdict ? { verdict: i.verdict } : {}),
          ...(i.tags?.length ? { tags: i.tags } : {}),
        };
        d.notes = [...(d.notes || []), note!];
      });
      return note;
    },
  },
  {
    name: 'features',
    fr: 'FR3',
    description:
      'What can be measured about a layer (or every layer of a scene): its entrance (preset, time, time after the cut, spring, overshoot, settle, peak speed, distance), text (size at 1080p, length, split, stagger, typing rate), blur peak, press, and its scene (transition in and out, length). Taste rules and cases speak in these names.',
    input: { type: 'object', required: ['composition'], properties: { composition: S.composition, scene: S.scene, layer: { type: 'string' } } },
    positional: ['composition'],
    run: (ctx, i) => {
      const c = ctx.project.compiled({ composition: i.composition });
      return c.scenes
        .filter((s) => !i.scene || s.id === i.scene)
        .flatMap((s) => s.layers.filter((l) => !i.layer || l.id === i.layer).map((l) => ({ scene: s.id, layer: l.id, features: features(c, s, l) })));
    },
  },
  {
    name: 'cases',
    fr: 'FR3',
    description: "Every good and bad case (a note with a verdict) in the project's compositions, measured at its layer or scene.",
    input: { type: 'object', properties: {} },
    run: (ctx) => allCases(ctx),
  },
  {
    name: 'distill',
    fr: 'FR3',
    description:
      'Propose taste rules from the good and bad cases: for each measured feature, a bound every bad case breaks and no good case does (a max or min halfway between, or the names to avoid), ranked by how many cases back it. Proposals are not applied; accept_rule writes one into TASTE.md. Rules TASTE.md already has for a feature are not proposed again.',
    input: { type: 'object', properties: { min_support: { type: 'integer', minimum: 2, default: 2 }, limit: { type: 'integer', minimum: 1, default: 10 } } },
    run: (ctx, i) => {
      const cases = allCases(ctx);
      return {
        cases: { good: cases.filter((x) => x.verdict === 'good').length, bad: cases.filter((x) => x.verdict === 'bad').length },
        proposals: distill(cases, ctx.project.taste().rules, i.min_support || 2).slice(0, i.limit || 10),
      };
    },
  },
  {
    name: 'accept_rule',
    fr: 'FR3',
    mutates: true,
    description:
      'Write a taste rule into TASTE.md (rules:), replacing one with the same id: usually a proposal from distill, as is or adjusted. It must still hold for its own cases (each bad value breaks it, no good one does); CI keeps checking that.',
    input: {
      type: 'object',
      required: ['rule'],
      properties: { rule: { type: 'object', description: '{ id, feature, max? | min? | not? | only?, where?: { type }, severity?, because?, cases? }' } },
    },
    run: (ctx, i) => {
      const rule = checkRule(i.rule);
      if (typeof rule === 'string') throw new Error(`not a taste rule: ${rule}`);
      const broken = regressions(rule);
      if (broken.length) throw new Error(`the rule contradicts its own cases: ${broken.join('; ')}`);
      writeRule(ctx.project.dir, rule);
      return { rule, file: 'TASTE.md' };
    },
  },
  {
    name: 'resolve_note',
    fr: 'FR7',
    description: 'Mark a review note resolved, with what was changed.',
    mutates: true,
    input: {
      type: 'object',
      required: ['composition', 'id'],
      properties: { composition: S.composition, id: { type: 'string' }, resolution: { type: 'string' } },
    },
    run: (ctx, i) => {
      let note: Note | undefined;
      mutateComposition(ctx, i.composition, (d) => {
        note = (d.notes || []).find((n) => n.id === i.id);
        if (!note) throw new Error(`note ${i.id} not found`);
        Object.assign(note, { status: 'resolved', ...(i.resolution ? { resolution: i.resolution } : {}) });
      });
      return note;
    },
  },
  // ------------------------------------------------------------------ languages
  {
    name: 'list_strings',
    fr: 'FR1',
    description:
      'Every readable string (text layers, component labels and titles) with where it appears and its translation in lang. missing=true lists only untranslated ones: translate those and save them with put_strings.',
    input: {
      type: 'object',
      required: ['lang'],
      properties: { lang: S.lang, composition: S.composition, missing: { type: 'boolean', default: false } },
    },
    positional: ['lang'],
    run: (ctx, i) => {
      const docs = i.composition
        ? [ctx.project.stageDoc(i.composition)]
        : [...ctx.project.list('compositions').map((n) => ctx.project.stageDoc(n)), { assets: ctx.project.assets(), scenes: [] }];
      const found = new Map<string, Where[]>();
      for (const d of docs)
        for (const [s, w] of collectText(d, ctx.project.components())) {
          const all = [...(found.get(s) || []), ...w];
          found.set(s, [...new Map(all.map((x) => [JSON.stringify(x), x])).values()]);
        }
      const m = i.lang === ctx.project.sourceLang ? null : ctx.project.messages(i.lang);
      return [...found]
        .map(([source, where]) => ({ source, translation: m ? (m[source] ?? null) : source, where }))
        .filter((x) => !i.missing || x.translation === null);
    },
  },
  {
    name: 'put_strings',
    fr: 'FR1',
    description:
      'Save translations for a language into locales/<lang>.json: { "source string": "translation" }, merged with what is there; null removes one. Keep "icon:" prefixes in labels as they are.',
    mutates: true,
    input: {
      type: 'object',
      required: ['lang', 'strings'],
      properties: { lang: S.lang, strings: { type: 'object', additionalProperties: { type: ['string', 'null'] } } },
    },
    positional: ['lang'],
    run: (ctx, i) => {
      if (i.lang === ctx.project.sourceLang) throw new Error(`${i.lang} is the source language; edit the documents instead`);
      const m: Record<string, string> = { ...ctx.project.messages(i.lang) };
      for (const [k, v] of Object.entries(i.strings as Record<string, string | null>)) {
        if (v === null) delete m[k];
        else m[k] = v;
      }
      ctx.project.putMessages(i.lang, m);
      return { lang: i.lang, strings: Object.keys(m).length };
    },
  },
  // ------------------------------------------------------------------ check & render
  {
    name: 'lint',
    fr: 'FR3',
    description:
      'Scene lint for a composition or an asset: data rules (tokens, timeline, beat grid, springs settling, dead holds, reading time) and, unless render=false, render rules in light and dark (safe area, overflow, overlap, contrast). Every issue carries a fix hint.',
    input: { type: 'object', properties: { composition: S.composition, asset: S.asset, lang: S.lang, render: { type: 'boolean', default: true } } },
    positional: ['composition'],
    run: (ctx, i) => {
      needTarget(i);
      return lint(ctx, i);
    },
  },
  {
    name: 'motion',
    fr: 'FR3',
    description:
      'Motion table of a composition or an asset: every keyframed move with its layer, time, preset and role (none = hand-keyed), from → to, spring (stiffness, damping), overshoot, settle seconds and peak edge speed in px/s at 1080p. The numbers the motion rules audit.',
    input: { type: 'object', properties: { composition: S.composition, asset: S.asset, scene: S.scene } },
    positional: ['composition'],
    run: (ctx, i) => {
      needTarget(i);
      const c = ctx.project.compiled(target(i));
      return c.scenes
        .filter((s) => !i.scene || s.id === i.scene)
        .flatMap((s) =>
          [...s.layers, ...(s.camera ? [s.camera] : [])].flatMap((l) =>
            layerMoves(c, l, s.start).map(({ curve, ...m }) => ({
              scene: s.id,
              layer: l.id,
              ...m,
              ...(curve
                ? {
                    ...(curve.bezier ? { bezier: curve.bezier } : { stiffness: curve.stiffness, damping: curve.damping }),
                    overshoot: curve.overshoot,
                    settle: curve.settle,
                  }
                : { unresolved: true }),
            })),
          ),
        );
    },
  },
  {
    name: 'still',
    fr: 'FR4',
    description: 'Render PNG frames of a composition or asset at the given times (headless). Times snap to whole frames; t: [2.5, "80f", "4b"].',
    input: {
      type: 'object',
      required: ['t'],
      properties: { composition: S.composition, asset: S.asset, t: { type: 'array', items: S.time, minItems: 1 }, theme: S.theme, lang: S.lang },
    },
    positional: ['composition', 't'],
    image: true,
    run: async (ctx, i) => {
      needTarget(i);
      const dir = path.join(ctx.outDir, 'stills', (i.asset || i.composition) + langSuffix(i));
      const files = await ctx.renderer.stills(
        target(i),
        i.t.map((t: number | string) => toFrame(ctx, i, t)),
        { theme: i.theme, outDir: dir },
      );
      return files.map((f) => ({ frame: f.frame, t: +f.t.toFixed(3), file: rel(ctx, f.file) }));
    },
  },
  {
    name: 'sheet',
    fr: 'FR4',
    description: 'Contact sheet (PNG grid) of a composition: several frames per scene, labelled with their time.',
    input: {
      type: 'object',
      required: ['composition'],
      properties: { composition: S.composition, theme: S.theme, lang: S.lang, perScene: { type: 'integer', minimum: 1, maximum: 6, default: 3 } },
    },
    positional: ['composition'],
    image: true,
    run: async (ctx, i) => {
      const c = ctx.project.compiled(target(i));
      const files = await ctx.renderer.stills(target(i), keyFrames(c, i.perScene || 3), {
        theme: i.theme,
        outDir: path.join(ctx.outDir, 'tmp', i.composition + langSuffix(i)),
      });
      const out = contactSheet(files, path.join(ctx.outDir, `${i.composition}${langSuffix(i)}-sheet${i.theme ? '-' + i.theme : ''}.png`));
      return { file: rel(ctx, out) };
    },
  },
  {
    name: 'render',
    fr: 'FR4',
    description:
      'Render a composition, or one part of it (scene, or from/to), to MP4: H.264, full size, frame-exact, parallel workers. lang picks the language; lang="all" writes one video per language (<name>-<lang>.mp4). For a quick look use preview.',
    input: {
      type: 'object',
      required: ['composition'],
      properties: {
        composition: S.composition,
        scene: S.scene,
        from: S.time,
        to: S.time,
        theme: S.theme,
        lang: { ...S.lang, pattern: '^(all|[a-z]{2,3}(-[A-Za-z0-9]{2,8})*)$', description: S.lang.description + '. "all" renders one video per language' },
        workers: { type: 'integer', minimum: 1, maximum: 8, default: 3 },
        out: { type: 'string' },
        background: S.background,
      },
    },
    positional: ['composition'],
    run: async (ctx, i) => {
      const all = i.lang === 'all';
      if (all && i.out) throw new Error('out names one file; with lang "all" the videos go to out/<name>-<lang>.mp4');
      const langs: (string | undefined)[] = all ? ctx.project.langs() : [i.lang];
      const items = langs.map((lang) => {
        const one = { ...i, lang };
        const rg = range(ctx, one);
        const part = i.scene || i.from !== undefined || i.to !== undefined ? `-f${rg.fromFrame}-${rg.toFrame}` : '';
        const suffix = all ? '-' + lang : langSuffix(one);
        const out = path.resolve(ctx.project.dir, i.out || path.join(ctx.outDir, `${i.composition}${suffix}${part}${i.theme ? '-' + i.theme : ''}.mp4`));
        return { rg, target: target(one), options: { out, workers: i.workers || 3, theme: i.theme, range: rg } };
      });
      const program = (onFrame?: Progress) => ctx.renderer.videosE(items, onFrame);
      if (background(ctx, i)) return ctx.renderer.start('render', i, program);
      const rs = await ctx.renderer.run(program());
      const out = rs.map((r, k) => ({
        ...r,
        ...(all ? { lang: langs[k] } : {}),
        out: rel(ctx, r.out),
        from: +items[k].rg.from.toFixed(3),
        to: +items[k].rg.to.toFixed(3),
      }));
      return all ? out : out[0];
    },
  },
  {
    name: 'preview',
    fr: 'FR4',
    description:
      'Quick headless look at part of a composition or an asset: a small, fast-encoded MP4 of the range plus a strip of frames across it (returned as an image). Pick the part with scene, or from/to (seconds, "80f", "4b").',
    input: {
      type: 'object',
      properties: {
        composition: S.composition,
        asset: S.asset,
        scene: S.scene,
        from: S.time,
        to: S.time,
        theme: S.theme,
        lang: S.lang,
        scale: { type: 'number', minimum: 0.1, maximum: 1, default: 0.5, description: 'Pixel scale: 0.5 renders 960×540 for a 1080p composition' },
        strip: { type: 'integer', minimum: 0, maximum: 12, default: 6, description: 'Frames in the strip image (0 = none)' },
        video: { type: 'boolean', default: true },
        background: S.background,
      },
    },
    positional: ['composition'],
    image: true,
    run: async (ctx, i) => {
      needTarget(i);
      const rg = range(ctx, i);
      const name = `${i.asset || i.composition}${langSuffix(i)}-f${rg.fromFrame}-${rg.toFrame}${i.theme ? '-' + i.theme : ''}`;
      const program = (onFrame?: Progress) =>
        ctx.renderer.previewE(target(i), {
          range: rg,
          theme: i.theme,
          scale: i.scale,
          strip: i.strip,
          video: i.video !== false,
          outDir: path.join(ctx.outDir, 'preview'),
          name,
          onFrame,
        });
      if (background(ctx, i)) return ctx.renderer.start('preview', i, program);
      const r = await ctx.renderer.run(program());
      return {
        ...r,
        from: +rg.from.toFixed(3),
        to: +rg.to.toFixed(3),
        video: r.video && rel(ctx, r.video),
        file: r.strip && rel(ctx, r.strip),
        strip: undefined,
      };
    },
  },
  {
    name: 'jobs',
    fr: 'FR4',
    description: 'Background render jobs with status and progress (done/total frames). With job, that one job; wait=true waits for it to finish.',
    input: { type: 'object', properties: { job: { type: 'string' }, wait: { type: 'boolean', default: false } } },
    run: async (ctx, i) => (i.job ? (i.wait ? ctx.renderer.wait(i.job) : ctx.renderer.describe(i.job)) : ctx.renderer.list()),
  },
  {
    name: 'cancel',
    fr: 'FR4',
    description: 'Cancel a background render job. Its pages close and its encoder is killed; frames already rendered stay in the cache.',
    input: { type: 'object', required: ['job'], properties: { job: { type: 'string' } } },
    positional: ['job'],
    run: (ctx, i) => ctx.renderer.cancel(i.job),
  },
  {
    name: 'ci',
    fr: 'FR5',
    description:
      'Project CI: lint every composition and asset (render rules, light + dark), render key frames and compare with golden frames, write contact sheets and out/ci/report.json. update=true rewrites the goldens.',
    input: { type: 'object', properties: { update: { type: 'boolean', default: false }, composition: S.composition } },
    run: (ctx, i) => ci(ctx, i),
  },
  {
    name: 'compare',
    fr: 'FR5',
    description:
      'Compare a stretch of a composition with the same stretch of a reference video, frame by frame: how much is on screen (ink), where it sits, how sharp it is. Returns the lag that lines them up (positive: the composition is late), when each arrives and lands, and plain findings ("arrives sharp where the reference arrives blurred"). region crops both to [x, y, w, h] fractions, e.g. around one headline.',
    input: {
      type: 'object',
      required: ['composition', 'reference', 't', 'ref_t', 'dur'],
      properties: {
        composition: S.composition,
        reference: { type: 'string', description: 'Reference video: a path in the project (media/ref.mov) or an absolute path' },
        t: { ...S.time, description: 'Start in the composition' },
        ref_t: { type: 'number', minimum: 0, description: 'Start in the reference, seconds' },
        dur: { type: 'number', exclusiveMinimum: 0, maximum: 10, description: 'Seconds to compare' },
        region: { type: 'array', items: { type: 'number', minimum: 0, maximum: 1 }, minItems: 4, maxItems: 4 },
        theme: S.theme,
        rows: { type: 'boolean', default: false, description: 'Include the per-frame measurements' },
      },
    },
    positional: ['composition', 'reference'],
    run: async (ctx, i) => {
      const c = ctx.project.compiled(target(i));
      const fps = c.meta.fps;
      const first = toFrame(ctx, i, i.t);
      const n = Math.min(Math.round(i.dur * fps), c.frames - first);
      const ref = path.isAbsolute(i.reference) ? i.reference : path.join(ctx.project.dir, i.reference);
      const region = i.region as Region | undefined;
      const stills = await ctx.renderer.stills(
        target(i),
        Array.from({ length: n }, (_, k) => first + k),
        { theme: i.theme, outDir: path.join(ctx.outDir, 'tmp', 'compare-' + i.composition) },
      );
      const r = compareSeries(
        videoFrames(ref, i.ref_t, n, fps, region).map(measure),
        imageFrames(
          stills.map((s) => s.file),
          region,
        ).map(measure),
        fps,
      );
      return i.rows ? r : { ...r, rows: undefined };
    },
  },
  {
    name: 'judge',
    fr: 'FR5',
    description:
      'Model review of a composition against judge/judge.md and the taste prose: renders light and dark contact sheets, runs lint, and asks a vision model (DeepSeek on OpenCode Go, needs OPENCODE_GO_API_KEY) for a verdict, 1-5 scores and timed notes. Unless save=false the notes replace the judge\'s earlier open notes in the composition (author "judge"); it never edits anything else.',
    input: { type: 'object', required: ['composition'], properties: { composition: S.composition, lang: S.lang, save: { type: 'boolean', default: true } } },
    positional: ['composition'],
    mutates: true,
    run: (ctx, i) => judge(ctx, i as { composition: string; lang?: string; save?: boolean }),
  },
];

export const OPS: Record<string, Operation> = Object.fromEntries(OPERATIONS.map((o) => [o.name, o]));

const ajv = new Ajv({ allErrors: true, useDefaults: true, strict: false });
for (const o of OPERATIONS) o.validate = ajv.compile(o.input);

export const registry = {
  operations: OPERATIONS,
  describe: () => OPERATIONS.map((o) => ({ name: o.name, fr: o.fr, description: o.description, mutates: !!o.mutates, input: o.input })),
  async run(name: string, input: unknown, ctx: Context): Promise<unknown> {
    const op = OPS[name];
    if (!op) throw new Error(`unknown operation "${name}". Run "moga help" to list them.`);
    const i = structuredClone((input || {}) as In);
    if (!op.validate!(i)) throw new Error(`invalid input for ${name}: ${ajv.errorsText(op.validate!.errors)}`);
    const result = await op.run(ctx, i);
    if (op.mutates && ctx.onChange) ctx.onChange({ op: name, input: i });
    return result;
  },
};
