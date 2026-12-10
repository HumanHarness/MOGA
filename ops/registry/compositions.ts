// Writing assets and compositions (FR1): put one whole, start one, its format, nest one, nest elements in a new one,
// add code and sound, patch it, move an element, set props. Part of the operation registry (DP6): ops/registry.ts lists these in OPERATIONS at their
// place, so the order every surface shows stays the same.
import { MEDIA_REF, pathOf } from '../media-ids.ts';
import fs from 'node:fs';
import path from 'node:path';
import { GRADE_OPERATIONS } from './grade.ts';
import { CAMERA, cameraEdit, elementOf, evenSides, formatSize, listOf, mediaRef, mutateComposition } from './editing.ts';
import { S } from './inputs.ts';
import { MG, applyPatch, type PatchOp } from '../project.ts';
import type { Compiled, Doc, Layer } from '../../core/types.ts';
import { COMPOSITION_ICONS, LABELS } from '../../core/labels.ts';
import { CLEAR } from '../../core/ground.ts';
import type { Operation } from '../operation.ts';
import { CODE_PARAMS, codeProps } from './code-params.ts';
import { TAGS_INPUT, tagMade } from './library-filing.ts';
import { NEST_ELEMENTS } from './nest-elements.ts';
import { upgradeCompositions } from '../separate-compositions.ts';

const LABEL = { enum: [...LABELS], description: `Colour label: ${LABELS.join(', ')} (default blue)` };
const ICON = { enum: [...COMPOSITION_ICONS], description: 'Icon the Studio shows for it (Lucide; default clapperboard)' };

/**
 * Where time t of a nested composition plays in the composition holding it, through the element from `from` to `to`
 * that shows it: MG.nestedTime taken back (its in, start and rate; a loop's t before its in is on its next pass), on a
 * whole frame of the outer composition and held inside the element's stretch.
 */
export function outerTime(p: Record<string, unknown>, from: number, to: number, t: number, fps: number, child?: Compiled): number {
  const rate = Number(p.rate) > 0 ? Number(p.rate) : 1;
  const len = child ? MG.duration(child) : 0;
  let into = t - (Number(p.in) || 0);
  if (into < 0 && p.loop && len > 0) into += len;
  const at = Math.round((from + (Number(p.start) || 0) + Math.max(0, into) / rate) * fps) / fps;
  return Math.max(from, Math.min(at, Math.max(from, to - 1 / fps)));
}

export const COMPOSITION_OPERATIONS: Operation[] = [
  {
    name: 'separate_compositions',
    fr: 'FR1',
    description:
      'Upgrade the project to independent composition files. Each former inline composition becomes a named file. Its parent places an instance by reference. Repeating the operation leaves existing files alone.',
    mutates: true,
    idempotent: true,
    input: { type: 'object', properties: {} },
    run: (ctx) => upgradeCompositions(ctx.project),
  },
  {
    name: 'put_asset',
    idempotent: true,
    fr: 'FR1',
    description:
      'Create or replace a whole asset: { description, type: text|shape|image|component, props, anim[], preview? }. To change a few props where the asset is used, edit_elements on the element leaves the asset alone.',
    mutates: true,
    input: {
      type: 'object',
      required: ['name', 'asset'],
      properties: { name: { ...S.name, description: 'Asset name' }, asset: { type: 'object', description: 'The whole asset' }, tags: TAGS_INPUT },
    },
    positional: ['name'],
    run: (ctx, i) => {
      MG.compile({ meta: { duration: 1 }, elements: [{ id: 'a', use: i.name }], assets: { [i.name]: i.asset } } as Doc, ctx.project.tokens());
      const put = ctx.project.put('assets', i.name, i.asset);
      tagMade(ctx.project, 'asset', i.name, i.tags);
      return put;
    },
  },
  {
    name: 'put_composition',
    idempotent: true,
    fr: 'FR1',
    description:
      'Create or replace a whole composition document: { version: 2, meta, elements } (a version 1 document is turned into this on the way in). It makes one that does not exist yet (no new_composition first), and each composition is an independent definition in compositions/<name>.json. Place it with a composition element that names it. In a project using independent files, a tree submitted in one call writes each embedded definition to its own file. A composition element naming another composition file (props.composition) plays that shot for its own length: give it end = start + the duration of that composition (over rate), as nest_composition does, or it lasts as long as what holds it, gone past its own end unless loop or hold. Footage is an element of type "video" (props src: a path under media/, or the absolute path of a linked video, as search kind reference gives it; in, start, rate, fit); music, voice-over and effects are elements of type "audio" (props src, in, volume, fadeIn, fadeOut; start and end place them; see add_sound).',
    mutates: true,
    input: {
      type: 'object',
      required: ['name', 'composition'],
      properties: { name: S.name, composition: { type: 'object', anyOf: [{ required: ['elements'] }, { required: ['scenes'] }] }, tags: TAGS_INPUT },
    },
    positional: ['name'],
    run: (ctx, i) => {
      const doc = mutateComposition(ctx, i.name, () => i.composition, true);
      tagMade(ctx.project, 'composition', i.name, i.tags);
      return doc;
    },
  },
  {
    name: 'new_composition',
    fr: 'FR1',
    description:
      'Start an empty composition with its format: a named size (`format`: 1080p, 2k, 4k, 720p, vertical = 9:16 1080×1920 for short video, vertical-2k, vertical-4k, square, portrait = 4:5, 4:3) or any width × height in pixels (even, 16 to 7680), and a frame rate (any from 1 to 120: 24, 25, 30, 50, 60…). `orientation` turns a named size: vertical 2k with "portrait", a vertical one on its side with "landscape". The format sets how the preview steps and what render writes; change it later with set_format. It lasts `duration` seconds (meta.duration) and holds no element yet. Its `background` is "transparent" unless given: nothing is painted behind its elements (an MP4 shows black there; WebM and ProRes keep the transparency), so when it will be exported as an MP4, consider a colour token such as {md.sys.color.surface}. Nest it in another composition with nest_composition. A small part (a 40×40 icon, a looping badge) is a composition of its own size too, made once and nested wherever it shows.',
    mutates: true,
    input: {
      type: 'object',
      required: ['name'],
      properties: {
        name: S.name,
        title: { type: 'string' },
        format: S.format,
        orientation: S.orientation,
        width: S.side,
        height: S.side,
        fps: { ...S.fps, default: 30 },
        duration: { type: 'number', exclusiveMinimum: 0, maximum: 3600, default: 5 },
        theme: { enum: ['light', 'dark'], default: 'light' },
        background: {
          type: 'string',
          default: CLEAR,
          description: 'What it paints behind its elements: "transparent" (nothing), a colour token such as {md.sys.color.surface}, or a colour',
        },
        label: LABEL,
        icon: ICON,
        tags: TAGS_INPUT,
      },
    },
    positional: ['name'],
    run: (ctx, i) => {
      if (ctx.project.list('compositions').includes(i.name)) throw new Error(`composition "${i.name}" exists already`);
      const size = formatSize(i, { width: 1920, height: 1080 });
      evenSides(size);
      const doc = mutateComposition(
        ctx,
        i.name,
        () => ({
          version: MG.DOC_VERSION,
          meta: {
            ...(i.title ? { title: i.title } : {}),
            ...size,
            fps: i.fps ?? 30,
            duration: i.duration ?? 5,
            theme: i.theme ?? 'light',
            background: i.background || CLEAR,
            ...(i.label ? { label: i.label } : {}),
            ...(i.icon ? { icon: i.icon } : {}),
          },
          elements: [],
        }),
        true,
      );
      tagMade(ctx.project, 'composition', i.name, i.tags);
      return { name: i.name, meta: doc.meta };
    },
  },
  {
    name: 'set_format',
    idempotent: true,
    fr: 'FR1',
    description:
      "Change a composition's size (a named `format`, or width and height in pixels; `orientation` turns it) or frame rate (1 to 120). Times stay in seconds, so elements keep their length; frames are counted at the new rate. Elements keep their pixel positions: move them for the new frame.",
    mutates: true,
    input: {
      type: 'object',
      required: ['composition'],
      properties: { composition: S.composition, format: S.format, orientation: S.orientation, width: S.side, height: S.side, fps: S.fps },
    },
    positional: ['composition'],
    run: (ctx, i) => {
      const cur = ctx.project.compiled({ composition: i.composition }).meta;
      const size = formatSize(i, { width: cur.width, height: cur.height });
      evenSides(size);
      const doc = mutateComposition(ctx, i.composition, (d) => {
        d.meta = { ...d.meta, ...size, ...(i.fps ? { fps: i.fps } : {}) };
      });
      return { composition: i.composition, meta: doc.meta };
    },
  },
  {
    name: 'set_label',
    idempotent: true,
    fr: 'FR1',
    description:
      'Give a composition its colour label and icon, as After Effects labels its layers: the Studio colours it with them wherever it shows (library, tabs, timeline bars, the pick box, chat), so compositions are told apart at a glance. Pick a label per composition when you make several (new_composition takes label and icon too); every kind of element already has its own fixed colour. `element` labels a composition nested inline in this one instead (a group). null takes one away (default: blue, clapperboard).',
    mutates: true,
    input: {
      type: 'object',
      required: ['composition'],
      properties: {
        composition: S.composition,
        element: { type: 'string', description: 'A composition nested inline in this one (its element id or name) to label instead' },
        label: { anyOf: [LABEL, { type: 'null' }] },
        icon: { anyOf: [ICON, { type: 'null' }] },
      },
    },
    positional: ['composition', 'label', 'icon'],
    run: (ctx, i) => {
      if (i.label === undefined && i.icon === undefined) throw new Error('give a label, an icon or both');
      const set = (o: { label?: unknown; icon?: unknown }) => {
        for (const k of ['label', 'icon'] as const) {
          if (i[k] === null) delete o[k];
          else if (i[k] !== undefined) o[k] = i[k];
        }
      };
      let out: { label?: unknown; icon?: unknown } = {};
      mutateComposition(ctx, i.composition, (d) => {
        if (!i.element) {
          d.meta = { ...d.meta };
          set(d.meta);
          out = d.meta;
          return;
        }
        const f = MG.findElement(d, i.element);
        if (!f || !Array.isArray(f.el.elements))
          throw new Error(
            `no composition nested inline as "${i.element}" in ${i.composition} (a composition referenced by name takes its own label: set_label on it)`,
          );
        set(f.el);
        out = f.el;
      });
      return { composition: i.composition, ...(i.element ? { element: i.element } : {}), label: out.label ?? null, icon: out.icon ?? null };
    },
  },
  {
    name: 'nest_composition',
    fr: 'FR1',
    description:
      'Place one composition inside another as an element (as a precomp in After Effects): a 9:16 card in a 16:9 video, a 4K shot shrunk into a frame, a 40×40 icon made once and placed in four corners (`loop` for a looping one). The nested one keeps its own size, frame rate, nested compositions and camera and plays from the element\'s `start` (seconds into the element) at `rate`, beginning `in` seconds into it; it plays for its own length (its duration less `in`, over `rate`, after `start`) and then the element ends, like a clip placed on a timeline; with `loop` or `hold` it lasts as long as what holds it, and edit_elements sets another start or end. Its box is w × h (default: its own size, so scale 1 is pixel for pixel; `scale` and keyframes move it like any element), filled by `fit`: contain (whole picture, default), cover (fills, cropped) or fill (stretched); `crop` { x, y, w, h } (its own px) shows only that region of it, fitted into the box (default box: the crop\'s size). It paints its own background unless its meta.background is "transparent". A composition cannot nest itself, directly or through others. The element is type "composition" with props.composition; change it later with edit_elements.',
    mutates: true,
    input: {
      type: 'object',
      required: ['composition', 'nested'],
      properties: {
        composition: S.composition,
        nested: { type: 'string', description: 'The composition to place inside (search kind composition)' },
        into: { type: 'string', description: 'A composition nested inline in this one to put it in (default: this composition itself)' },
        id: { type: 'string', description: "Element id (default: the nested composition's name)" },
        x: { type: 'number', description: 'Centre x in px (default: the frame centre)' },
        y: { type: 'number', description: 'Centre y in px (default: the frame centre)' },
        w: { type: 'number', exclusiveMinimum: 0, description: "Box width in px (default: the nested composition's width)" },
        h: { type: 'number', exclusiveMinimum: 0, description: "Box height in px (default: the nested composition's height)" },
        scale: { type: 'number', exclusiveMinimum: 0 },
        fit: { enum: ['contain', 'cover', 'fill'], default: 'contain' },
        crop: {
          type: 'object',
          required: ['x', 'y', 'w', 'h'],
          properties: {
            x: { type: 'number', minimum: 0 },
            y: { type: 'number', minimum: 0 },
            w: { type: 'number', exclusiveMinimum: 0 },
            h: { type: 'number', exclusiveMinimum: 0 },
          },
          additionalProperties: false,
          description: 'The region of it that shows, in its own px (x, y: top left)',
        },
        in: { type: 'number', minimum: 0, description: "Seconds into the nested composition at the element's start" },
        start: { type: 'number', minimum: 0, description: 'Seconds into the element it starts playing (held on its first frame before)' },
        rate: { type: 'number', exclusiveMinimum: 0, maximum: 16, description: 'Playback speed (1 = as made)' },
        loop: { type: 'boolean', description: 'Start over at its end instead of disappearing' },
        hold: { type: 'boolean', description: 'Stay on its last frame after its end instead of disappearing (a shot the camera is still leaving)' },
        radius: { type: 'number', minimum: 0, description: 'Corner radius of the box in px' },
      },
    },
    positional: ['composition', 'nested'],
    run: (ctx, i) => {
      if (!ctx.project.list('compositions').includes(i.nested)) throw new Error(`composition "${i.nested}" does not exist (search kind composition)`);
      const outer = ctx.project.compiled({ composition: i.composition }).meta;
      const id = i.id ?? i.nested;
      const props: Record<string, unknown> = { composition: i.nested, x: i.x ?? outer.width / 2, y: i.y ?? outer.height / 2 };
      for (const k of ['w', 'h', 'scale', 'fit', 'crop', 'in', 'start', 'rate', 'loop', 'hold', 'radius']) if (i[k] !== undefined) props[k] = i[k];
      // it lasts as long as it plays, like a clip on a timeline; looped or held, as long as what holds it
      const own = MG.duration(ctx.project.compiled({ composition: i.nested }));
      const plays = (i.start ?? 0) + Math.max(0, own - (i.in ?? 0)) / (i.rate ?? 1);
      const end = i.loop || i.hold || !(plays > 0) ? {} : { end: +plays.toFixed(3) };
      mutateComposition(ctx, i.composition, (d) => {
        if (MG.findElement(d, id)) throw new Error(`${i.composition} has an element "${id}" already: pass another id`);
        listOf(d, i.into).push({ id, type: 'composition', ...end, props: props as Layer['props'] });
      });
      const c = ctx.project.compiled({ composition: i.composition });
      const l = MG.layerOf(c, id)!;
      const n = c.nested![i.nested].meta;
      return {
        composition: i.composition,
        element: id,
        nested: { name: i.nested, width: n.width, height: n.height, fps: n.fps },
        box: { x: l.props.x, y: l.props.y, w: l.props.w, h: l.props.h },
        start: l.start,
        end: l.end,
      };
    },
  },
  NEST_ELEMENTS,
  {
    name: 'used_in',
    fr: 'FR1',
    idempotent: true,
    description:
      'The compositions that nest this one: one row per element that shows it (composition, element, the nested composition it sits in, its start and end in seconds). With t (seconds into this composition), each row also gives at: the time in that composition where t of this one plays (in, start and rate of the element taken back, held inside its start and end). Empty for a composition nothing nests.',
    input: {
      type: 'object',
      required: ['composition'],
      properties: {
        composition: S.composition,
        t: { type: 'number', minimum: 0, description: 'A time in this composition (s): each row gives where it plays there' },
      },
    },
    positional: ['composition', 't'],
    run: (ctx, i) => {
      const uses: { composition: string; element: string; name?: string; in: string; start: number; end: number; at?: number }[] = [];
      for (const n of ctx.project.list('compositions')) {
        if (n === i.composition || !MG.nestedNames(ctx.project.get('compositions', n)).includes(i.composition)) continue;
        const c = ctx.project.compiled({ composition: n });
        for (const l of MG.layersOf(c)) {
          if (l.type !== 'composition' || l.props.composition !== i.composition) continue;
          const use: (typeof uses)[number] = { composition: n, element: l.id, ...(l.name ? { name: l.name } : {}), in: l.group, start: l.start, end: l.end };
          if (typeof i.t === 'number') use.at = outerTime(l.props, l.start, l.end, i.t, c.meta.fps, c.nested?.[i.composition]);
          uses.push(use);
        }
      }
      return uses;
    },
  },
  {
    name: 'add_code',
    fr: 'FR1',
    description:
      'Add a code element: a page you write (HTML, CSS, JavaScript) drawn into a box (the frame unless w, h are given: a small part, an icon or a badge, gets a box its own size; used in several places, make it a composition of that size and nest it), for what keyframes cannot say: three.js and WebGL 3D, shaders, canvas, particles and physics, GSAP, Lottie, CSS animations. It runs in a sandboxed frame (no network to the project, no operations) and gets `window.MOGA_CODE` = { fps, width, height, logicalWidth, logicalHeight, previewScale, seed, theme, colors: { "md.sys.color.primary": "#…", … }, t }. Use width/height for canvas backing pixels and logicalWidth/logicalHeight for layout. A smaller Studio preview asks for fewer drawing pixels (previewScale from 1 down to 1/16); exports are full size. Set the canvas CSS size independently (e.g. width:100%;height:100%). How it is driven (`drive`, default auto, picked from what the page offers): seek — set `window.seek = (t) => { … }` and draw time t (seconds from the element\'s start); any frame in any order, the fastest and the one to prefer, e.g. three.js: pose the scene for t and call renderer.render. adapter — no seek and no clock of its own: GSAP timelines, Lottie and CSS / Web Animations are seeked to t for you. clock — anything else (requestAnimationFrame loops, timers, Date, performance.now, stateful simulations): its clocks are virtual and step exactly one frame at a time, so frames are the same every run, but reaching a time means stepping there from the start (scrubbing back reloads the page). Math.random is seeded by `seed` in every mode. three.js is there already: `import * as THREE from "three"` and its addons from "three/addons/…" in a module script (the skill:three-d guide). Load other libraries from the project (import_file, then "/media/<file>" in an import or a script src) rather than the network. Values the page moves by (a camera angle, a progress, a speed) can be MOGA keyframes instead of numbers in the code, so each segment has its own curve like any keyframe (a bezier [x1, y1, x2, y2], a spring, a named curve): declare each in params (its type, range, unit and the name a person sees: what the Studio\'s knobs for it are made from; a person tunes these, so declare every value the page reads), set props "param:<name>" and keyframe "param:<name>" with edit_elements, and the page reads them at t as `MOGA_CODE.params.<name>` and as seek\'s second argument, `window.seek = (t, params) => { … }`. To shape a move inside the code instead, `MOGA_CODE.bezier(u, [x1, y1, x2, y2])` is the same speed curve a keyframe takes (u from 0 to 1). The element is type "code" with props.html; change it later with edit_elements (props html, drive, seed, params; start; motion; keyframes) like any element.',
    mutates: true,
    input: {
      type: 'object',
      required: ['composition'],
      properties: {
        composition: S.composition,
        html: { type: 'string', description: 'The page: markup, <style> and <script> (module scripts work)' },
        file: { type: 'string', description: 'Or an .html file on disk (absolute, or relative to the project) whose text becomes html' },
        into: { type: 'string', description: 'A composition nested inline in this one to put it in (default: this composition itself)' },
        id: {
          type: 'string',
          description:
            'Element id (default: "code"). A code element of that id already there gets this page instead (its box stays unless given): edit the .html file, then add_code { file, id } again',
        },
        x: { type: 'number', description: 'Centre x in px (default: the frame centre)' },
        y: { type: 'number', description: 'Centre y in px (default: the frame centre)' },
        w: { type: 'number', exclusiveMinimum: 0, description: 'Box width in px (default: the frame width; a small part gets its own: 40 for a 40 px icon)' },
        h: { type: 'number', exclusiveMinimum: 0, description: 'Box height in px (default: the frame height; a small part gets its own)' },
        start: { type: 'number', minimum: 0, description: "Seconds into the element where the page's time 0 falls (held on its first frame before)" },
        drive: { enum: ['auto', 'seek', 'adapter', 'clock'], default: 'auto' },
        seed: { type: 'integer', minimum: 1, description: 'Seed for Math.random (default 1)' },
        radius: { type: 'number', minimum: 0, description: 'Corner radius of the box in px' },
        params: CODE_PARAMS,
      },
    },
    positional: ['composition'],
    run: (ctx, i) => {
      if ((i.html === undefined) === (i.file === undefined)) throw new Error('give the page as html or as file, one of the two');
      const html = i.html ?? fs.readFileSync(path.resolve(ctx.project.dir, i.file), 'utf8');
      const meta = ctx.project.compiled({ composition: i.composition }).meta;
      const id = i.id ?? 'code';
      const box = { x: i.x ?? meta.width / 2, y: i.y ?? meta.height / 2, w: i.w ?? meta.width, h: i.h ?? meta.height };
      let updated = false;
      mutateComposition(ctx, i.composition, (d) => {
        const had = MG.findElement(d, id)?.el;
        if (had && had.type !== 'code') throw new Error(`${i.composition} has a ${had.type} element "${id}" already: pass another id`);
        if (had) {
          // the same code element again (a file edited and added again): its page is replaced, with anything else
          // given; its box stays unless given
          const given = Object.fromEntries((['x', 'y', 'w', 'h'] as const).filter((k) => i[k] !== undefined).map((k) => [k, i[k]]));
          had.props = { ...had.props, ...given, html, ...codeProps(i) } as Layer['props'];
          updated = true;
          return;
        }
        listOf(d, i.into).push({ id, type: 'code', props: { html, ...box, ...codeProps(i) } as Layer['props'] });
      });
      const l = MG.layerOf(ctx.project.compiled({ composition: i.composition }), id)!;
      return {
        composition: i.composition,
        element: id,
        ...(updated ? { updated: true } : {}),
        box: { x: l.props.x, y: l.props.y, w: l.props.w, h: l.props.h },
        bytes: html.length,
      };
    },
  },
  ...GRADE_OPERATIONS,
  {
    name: 'add_sound',
    fr: 'FR1',
    description:
      "Put music, a voice-over or an effect under a composition: an audio element, mixed in when a video renders and heard while the Studio plays. src is a sound file under media/ (bring one in with import_file first, or find one on MOGA Hub: hub_items { kind: media, use: sfx or music, query: what it should sound like }, then hub_import <package> --items media:<name>); at = seconds into the composition it starts (its start); in = seconds into the file; dur = how long it plays (default: to the end of the composition); volume (1 = as recorded); fadeIn and fadeOut in seconds (for a level that moves, a duck under a voice or a swell, keyframe volume with edit_elements, each stop eased like any keyframe); id names the element (default: from the file name). A video element's own sound already plays with it (its props volume, fadeIn, fadeOut, muted): never add its file here too, or it plays twice.",
    mutates: true,
    input: {
      type: 'object',
      required: ['composition', 'src'],
      properties: {
        composition: S.composition,
        src: { type: 'string', minLength: 1 },
        at: { type: 'number', minimum: 0, default: 0 },
        in: { type: 'number', minimum: 0 },
        dur: { type: 'number', exclusiveMinimum: 0 },
        volume: { type: 'number', minimum: 0, maximum: 4 },
        fadeIn: { type: 'number', minimum: 0 },
        fadeOut: { type: 'number', minimum: 0 },
        id: { type: 'string', minLength: 1 },
      },
    },
    positional: ['composition', 'src'],
    run: (ctx, i) => {
      const { composition, id: wanted, at, dur, ...sound } = i;
      const ref = MEDIA_REF.exec(String(sound.src));
      const src = ref ? pathOf(ctx.project.dir, ref[1]) : String(sound.src).replace(/^\//, '');
      if (src === undefined) throw new Error(`${sound.src} is not a file of this project (search kind media lists them)`);
      if (!ctx.project.list('compositions').includes(composition)) throw new Error(`composition "${composition}" not found`);
      if (!path.isAbsolute(src) && !fs.existsSync(path.join(ctx.project.dir, src))) throw new Error(`no file at ${src}: import it with import_file first`);
      let element: Layer | undefined;
      mutateComposition(ctx, composition, (d) => {
        const ids = new Set(MG.elementIds(d));
        if (wanted && ids.has(wanted)) throw new Error(`there is already an element "${wanted}"`);
        const base =
          wanted ||
          src
            .split('/')
            .pop()!
            .replace(/\.[^.]*$/, '')
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '-')
            .replace(/^-+|-+$/g, '') ||
          'sound';
        let id = base;
        for (let k = 2; ids.has(id); k++) id = `${base}-${k}`;
        element = {
          id,
          type: 'audio',
          ...(at ? { start: at } : {}),
          ...(dur !== undefined ? { end: (at ?? 0) + dur } : {}),
          props: { ...sound, src: mediaRef(ctx.project.dir, src) },
        };
        (d.elements ??= []).push(element);
      });
      return { composition, element };
    },
  },
  {
    name: 'patch_composition',
    fr: 'FR1',
    description:
      'Apply an RFC 6902 JSON Patch (add, replace, remove, test) to a composition. In a list, a path step may be an item\'s id instead of its index, and an element\'s id or name finds it however deep it is nested: /elements/card1/props/x (the element ids get_composition and timeline show). Give each element you add a short name people would call it ("name": "标题"), unique in the composition: tools take it wherever they take an id. A nested composition\'s transition in is { type, dur } on it: type cut, fade, push, zoom, blur, iris, ink, slide, cover, uncover, cube, flip, split, clock, wipe or zoom-through (taste says what each does on the frame).',
    mutates: true,
    input: {
      type: 'object',
      required: ['name', 'patch'],
      properties: {
        name: { ...S.name, description: 'Composition name' },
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
    run: (ctx, i) =>
      mutateComposition(ctx, i.name, (d) => {
        // a path step may be an element's name too
        const names = MG.elementNames(d),
          ids = new Set(MG.elementIds(d));
        const plain = (k: string) => k.replace(/~1/g, '/').replace(/~0/g, '~');
        const path = (p: string) =>
          p
            .split('/')
            .map((k) => (!ids.has(plain(k)) && names.has(plain(k)) ? names.get(plain(k))! : k))
            .join('/');
        return applyPatch(
          d,
          (i.patch as PatchOp[]).map((o) => ({ ...o, path: path(o.path) })),
        );
      }),
  },
  {
    name: 'move_element',
    fr: 'FR1',
    description:
      'Change where an element is drawn among the elements of the composition it is in (drawn in order, the last on top): front (top of all), forward (above the next one), backward (below the one under it), back (under all). elements moves several in one change, each among its own. With into, move it into a composition nested inline in this one (or "" for this composition itself), on top; its start and end stay counted from its new parent\'s start.',
    mutates: true,
    input: {
      type: 'object',
      required: ['composition'],
      properties: {
        composition: S.composition,
        element: { type: 'string' },
        elements: { type: 'array', items: { type: 'string' }, minItems: 1, description: 'Several elements in one change, instead of element' },
        to: { enum: ['front', 'forward', 'backward', 'back'] },
        into: { type: 'string', description: 'A nested composition id, or "" for this composition itself' },
      },
    },
    run: (ctx, i) => {
      if (!i.to && i.into === undefined) throw new Error('give to (front, forward, backward, back) or into');
      const ids: string[] = i.elements ?? (i.element !== undefined ? [i.element] : []);
      if (!ids.length) throw new Error('give element or elements');
      mutateComposition(ctx, i.composition, (d) => {
        for (const id of ids) {
          const f = MG.findElement(d, id);
          if (!f) throw new Error(`element "${id}" is not in ${i.composition}`);
          if (i.into !== undefined) {
            if (i.into === id || (i.into && MG.isGroup(f.el) && MG.findElement({ elements: f.el.elements }, i.into)))
              throw new Error(`"${id}" cannot go into itself`);
            f.list.splice(f.index, 1);
            listOf(d, i.into).push(f.el);
            continue;
          }
          const ls = f.list,
            k = f.index;
          const to = i.to === 'front' ? ls.length - 1 : i.to === 'back' ? 0 : Math.max(0, Math.min(ls.length - 1, k + (i.to === 'forward' ? 1 : -1)));
          const [l] = ls.splice(k, 1);
          ls.splice(to, 0, l);
        }
      });
      return { elements: ids, ...(i.to ? { to: i.to } : {}), ...(i.into !== undefined ? { into: i.into } : {}) };
    },
  },
  {
    name: 'set_props',
    idempotent: true,
    fr: 'FR1',
    description:
      'Set static props on an element, or on several at once with elements (each merged over what the element has and its asset, so a prop it takes from its asset is set too). Values may be token refs like "{md.sys.color.primary}".',
    mutates: true,
    input: {
      type: 'object',
      required: ['composition'],
      properties: {
        composition: S.composition,
        element: { type: 'string', description: 'The element id' },
        props: { type: 'object' },
        elements: {
          type: 'array',
          description: 'Several elements in one change, instead of element and props',
          items: {
            type: 'object',
            required: ['element', 'props'],
            properties: { element: { type: 'string' }, props: { type: 'object' } },
          },
        },
      },
    },
    run: (ctx, i) => {
      const each: { element: string; props: Layer['props'] }[] = i.elements ?? (i.element && i.props ? [{ element: i.element, props: i.props }] : []);
      if (!each.length) throw new Error('set_props takes element and props, or elements: [{ element, props }]');
      return mutateComposition(ctx, i.composition, (d) => {
        for (const x of each) {
          const l = elementOf(d, x.element);
          if (CAMERA.test(x.element)) cameraEdit(x, d);
          l.props = { ...l.props, ...x.props };
        }
      });
    },
  },
];
