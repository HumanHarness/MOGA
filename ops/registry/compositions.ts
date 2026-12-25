// Writing assets and compositions (FR1): put one whole, start one, its format, nest one, nest elements in a new one,
// add code and sound, patch it, move an element, set props. Part of the operation registry (DP6): ops/registry.ts lists these in OPERATIONS at their
// place, so the order every surface shows stays the same.
import { GRADE_OPERATIONS } from './grade.ts';
import { LOUDNESS_OPERATIONS } from './loudness.ts';
import { SOUND_EFFECT_OPERATIONS } from './sound-effects.ts';
import { DUCK_OPERATIONS } from './duck.ts';
import { listOf, mutateComposition } from './editing.ts';
import { S } from './inputs.ts';
import { MG } from '../project.ts';
import type { Doc, Layer } from '../../core/types.ts';
import { ICON, LABEL } from '../../core/composition-rpc.ts';
import { rpcOperation, type Operation } from '../operation.ts';
import { CODE_PARAMS } from './code-params.ts';
import { TAGS_INPUT, tagMade } from './library-filing.ts';
import { tsxSetLabel, tsxSetFormat } from './tsx-compositions.ts';
import { tsxOf } from './tsx-read.ts';
import { NEST_ELEMENTS } from './nest-elements.ts';
import { upgradeCompositions } from '../separate-compositions.ts';
import { coded } from '../../core/error-code.ts';
import { tsxNewComposition, tsxPutComposition } from './tsx-new.ts';
import { checked, editTsx, readTsx } from './tsx-run.ts';
import { tsxUsedIn } from './tsx-used-in.ts';
import { tsxAddCode, tsxAddSound } from './tsx-add-more.ts';
import { tsxMoveElement } from './tsx-arrange.ts';
import { tsxSetProps } from './tsx-elements.ts';

export const COMPOSITION_OPERATIONS: Operation[] = [
  rpcOperation('separate_compositions', {
    fr: 'FR1',
    description:
      'Upgrade the project to independent composition files. Each former inline composition becomes a named file. Its parent places an instance by reference. Repeating the operation leaves existing files alone.',
    mutates: true,
    idempotent: true,
    run: (ctx) => upgradeCompositions(ctx.project),
  }),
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
  rpcOperation('put_composition', {
    idempotent: true,
    fr: 'FR1',
    description:
      'Create or replace a whole TSX composition from its source, written to compositions/<name>.tsx in canonical layout: the file exports one <Composition> as its default, with id="<name>". It makes one that does not exist yet (no new_composition first). A composition places another by importing its file.',
    mutates: true,
    positional: ['name'],
    run: (ctx, i) => {
      const rel = `compositions/${i.name}.tsx`;
      return checked(ctx, rel, () => tsxPutComposition(ctx, rel, i));
    },
  }),
  rpcOperation('new_composition', {
    fr: 'FR1',
    description:
      'Start a layer composition or, with `timeline: "tracks"`, a track composition with one empty track. Choose its format: a named size (`format`: 1080p, 2k, 4k, 720p, vertical = 9:16 1080×1920 for short video, vertical-2k, vertical-4k, square, portrait = 4:5, 4:3) or any width × height in pixels (even, 16 to 7680), and a frame rate (any from 1 to 120: 24, 25, 30, 50, 60…). `orientation` turns a named size: vertical 2k with "portrait", a vertical one on its side with "landscape". The format sets how the preview steps and what render writes; change it later with set_format. It lasts `duration` seconds (meta.duration), or whole frames ("1f": a one-frame composition, a picture written out with export_frame), and holds no element yet. Its `background` is "transparent" unless given: nothing is painted behind its elements (an MP4 shows black there; WebM and ProRes keep the transparency), so when it will be exported as an MP4, consider a colour token such as {md.sys.color.surface}. Nest it in another composition with nest_composition. A small part (a 40×40 icon, a looping badge) is a composition of its own size too, made once and nested wherever it shows.',
    mutates: true,
    positional: ['name'],
    run: (ctx, i) => {
      const rel = `compositions/${i.name}.tsx`;
      return checked(ctx, rel, () => tsxNewComposition(ctx, rel, i));
    },
  }),
  rpcOperation('set_format', {
    idempotent: true,
    fr: 'FR1',
    description:
      'Change a composition\'s size (a named `format`, or width and height in pixels; `orientation` turns it), frame rate (1 to 120), duration (seconds, or whole frames: "1f") or background. Times stay in seconds, so elements keep their length; frames are counted at the new rate. Elements keep their pixel positions: move them for the new frame.',
    mutates: true,
    positional: ['composition'],
    run: editTsx(tsxSetFormat),
  }),
  {
    name: 'set_label',
    idempotent: true,
    fr: 'FR1',
    description:
      'Give a composition its colour label and icon, as After Effects labels its layers: the Studio colours it with them wherever it shows (library, tabs, timeline bars, the pick box, chat), so compositions are told apart at a glance. Pick a label per composition when you make several (new_composition takes label and icon too); every kind of element already has its own fixed colour. `element` labels a composition nested inline in this one instead (a group). null takes one away (default: blue, layers).',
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
      const tsx = tsxOf(ctx, i);
      if (tsx) return tsxSetLabel(ctx, tsx, i);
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
        if (MG.findElement(d, id)) throw coded('element/taken', { id }, `${i.composition} has an element "${id}" already: pass another id`);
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
  rpcOperation('used_in', {
    fr: 'FR1',
    idempotent: true,
    description:
      'The compositions that nest this one: one row per element that shows it (composition, element, the nested composition it sits in, its start and end in seconds). With t (seconds into this composition), each row also gives at: the time in that composition where t of this one plays (in, start and rate of the element taken back, held inside its start and end). Empty for a composition nothing nests.',
    positional: ['composition', 't'],
    run: readTsx(tsxUsedIn),
  }),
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
    run: editTsx(tsxAddCode),
  },
  ...GRADE_OPERATIONS,
  ...LOUDNESS_OPERATIONS,
  ...SOUND_EFFECT_OPERATIONS,
  ...DUCK_OPERATIONS,
  {
    name: 'add_sound',
    fr: 'FR1',
    description:
      "Put music, a voice-over or an effect under a composition: an audio element, mixed in when a video renders and heard while the Studio plays. src is a sound file under media/ (bring one in with import_file first, or find one on MOGA Hub: hub_items { kind: media, use: sfx or music, query: what it should sound like }, then hub_import <package> --items media:<name>); at = seconds into the composition it starts (its start); in = seconds into the file; dur = how long it plays (default: to the end of the composition); in a composition whose parts play one after another (sequence) it takes no turn: it sits over the part playing at `at` (attach), to that part's end unless dur; volume (1 = as recorded); fadeIn and fadeOut in seconds (for a level that moves, a duck under a voice or a swell, keyframe volume with edit_elements, each stop eased like any keyframe); id names the element (default: from the file name). A video element's own sound already plays with it (its props volume, fadeIn, fadeOut, muted): never add its file here too, or it plays twice.",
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
    run: editTsx(tsxAddSound),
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
    run: editTsx(tsxMoveElement),
  },
  {
    name: 'set_props',
    idempotent: true,
    fr: 'FR1',
    description:
      'Set static props on an element, or on several at once with elements (each merged over what the element has and its asset, so a prop it takes from its asset is set too; null removes one). Values may be token refs like "{md.sys.color.primary}".',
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
    run: editTsx(tsxSetProps),
  },
];
