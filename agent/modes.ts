// Modes (DP8, experiment): a conversation for a small model that builds and changes a film from the project's
// components alone (compose), or edits it from its media (edit). The full toolset is design. It sends four of MOGA's operations (read a composition or an element's values, add or remove with a patch, change
// elements), each with a schema cut to what placing components, keying what they expose and timing them needs, and a
// short system prompt that lists the components, so a turn reads a few thousand tokens instead of tens of thousands
// and has fewer ways to go wrong. Everything else (look, search, files, presets, taste, feedback) is out of reach.
import type { Components } from '../core/types.ts';

/** compose: build from the project's motion components; edit: cut it from its footage, pictures and sound (no code,
 * shapes or motion). Without a mode a conversation designs, with every operation. */
export const MODES = ['compose', 'edit'] as const;
/** A mode as saved before the rename (lite, cut), read as its new name. */
export const modeOf = (m: unknown): ChatMode | undefined => (m === 'compose' || m === 'lite' ? 'compose' : m === 'edit' || m === 'cut' ? 'edit' : undefined);
export type ChatMode = (typeof MODES)[number];
/** The operations a mode's conversation sends, and nothing else. */
export const MODE_TOOLS = ['get_composition', 'element_params', 'patch_composition', 'edit_elements'];
const EASE = '{md.sys.motion.spring.standard.spatial.default}';

const time = { type: ['number', 'string'], description: 'Seconds on the clock of the composition that holds it' };
/** The schemas the model reads in a mode, written for it; the operation still checks its own full one. */
const SCHEMAS: Record<string, { description: string; parameters: unknown }> = {
  element_params: {
    description: "Read an element's editable properties, units, defaults and keyframes. Pass t for values at a time in seconds from its start.",
    parameters: {
      type: 'object',
      required: ['composition', 'element'],
      properties: { composition: { type: 'string' }, element: { type: 'string' }, t: { type: 'number', minimum: 0 }, stops: { type: 'boolean' } },
    },
  },
  edit_elements: {
    description:
      'Change existing elements, all of them in one call: props (one attr of a component as "attr:<name>": value; null removes), start and end, keyframes.',
    parameters: {
      type: 'object',
      required: ['composition', 'elements'],
      properties: {
        composition: { type: 'string', description: 'Composition name' },
        elements: {
          type: 'array',
          items: {
            type: 'object',
            required: ['element'],
            properties: {
              element: { type: 'string', description: 'Element id' },
              props: { type: 'object', description: 'e.g. { "attr:title": "Hi", "attr:side": "right" }' },
              start: time,
              end: time,
              dur: { ...time, description: 'In a sequence: how long this part lasts' },
              keyframes: {
                type: 'object',
                description: `Per prop its stops, t in seconds from the element's start: { "attr:active": [{ "t": 1, "v": 0 }, { "t": 2.5, "v": 1 }] }; ease defaults to ${EASE}; null clears`,
              },
            },
          },
        },
      },
    },
  },
  patch_composition: {
    description:
      'Add, replace or remove anything in a composition with a JSON Patch, every change in one call. A path step may be an id: /elements/intro/elements/- adds to the nested composition intro.',
    parameters: {
      type: 'object',
      required: ['name', 'patch'],
      properties: {
        name: { type: 'string', description: 'Composition name' },
        patch: {
          type: 'array',
          items: {
            type: 'object',
            required: ['op', 'path'],
            properties: { op: { enum: ['add', 'replace', 'remove'] }, path: { type: 'string' }, value: {} },
          },
        },
      },
    },
  },
  get_composition: {
    description: 'Read a composition in full, or one element of it (keyframes and long props the index cuts).',
    parameters: {
      type: 'object',
      required: ['name'],
      properties: { name: { type: 'string', description: 'Composition name' }, element: { type: 'string', description: 'Element id (not a path)' } },
    },
  },
};

/** The function a mode's conversation sends for an operation (undefined: not one it sends). */
export function modeFunction(name: string, mode: ChatMode = 'compose'): { description: string; parameters: unknown } | undefined {
  const f = SCHEMAS[name];
  // an edit has no components: its props are the element's own (text, color, src, volume …)
  if (mode !== 'edit' || name !== 'edit_elements' || !f) return f;
  return JSON.parse(
    JSON.stringify(f)
      .replace(
        'props (one attr of a component as \\"attr:<name>\\": value; null removes)',
        "props (the element's own, e.g. text, color, src, in, volume; null removes)",
      )
      .replace('e.g. { \\"attr:title\\": \\"Hi\\", \\"attr:side\\": \\"right\\" }', 'e.g. { \\"text\\": \\"Hi\\", \\"color\\": \\"#ff0000\\" }'),
  );
}

const first = (s = '') => s.split(/(?<=\.)\s/)[0] ?? s;
/** One line per component: what it is, then its attrs (=default, * keyable). */
export function componentLines(components: Components): string {
  return Object.entries(components)
    .map(([tag, s]) => {
      const attrs = Object.entries(s.properties).map(([k, p]) => {
        const d = p.enum
          ? `=${p.enum.join('|')}`
          : p.default !== undefined && typeof p.default !== 'object' && p.default !== '' && !p['x-m3e-text']
            ? `=${p.default}`
            : '';
        // what a keyable attr's numbers mean, which its name does not say
        const means = p['x-m3e-animatable'] && p.description ? ` (${first(p.description).replace(/\.$/, '')})` : '';
        return `${k}${p['x-m3e-animatable'] ? '*' : ''}${d}${means}`;
      });
      return `- ${tag}: ${first(s.description)} attrs: ${attrs.join(', ')}`;
    })
    .join('\n');
}

/** The standing instructions of a compose conversation. */
function componentSystem(project: string, components: Components): string {
  return `You build and change the film of the MOGA project "${project}" from its motion components.
${TOOLS}
Components. A component is one element over the whole frame; its motion is built in. You choose its words, when it is on, and the keys:
{"id":"title","type":"component","start":0,"end":4.5,"props":{"tag":"title-card","x":960,"y":540,"w":1920,"h":1080,"attrs":{"title":"…"}}}
(x, y: the frame's centre, w, h: its size.) It leaves so it is gone at its end. Give it about 2 s plus reading time (1 s per 3 words or 6 Chinese characters); a lower third twice that. Keys on an attr marked *: in an element you add, its "anim" list, each move {"prop":"attr:<name>","from","to","at","dur"} (at: seconds from the element's start; "from" only on the first), e.g. "anim":[{"prop":"attr:active","from":-1,"to":0,"at":1,"dur":0.5},{"prop":"attr:active","to":1,"at":2.5,"dur":0.5}]; on an existing element, edit_elements keyframes. Change one attr with props {"attr:<name>": value}. Subtitles and lower thirds go over another element, on top; the other full-frame ones take turns.
${componentLines(components)}
A film of several parts: one nested composition per part, end to end, each {"id","type":"composition","start","end","transition":{"type":"fade","dur":0.4},"elements":[…]} (the first without transition); times inside count from its start. A film lasts until its last element ends (unless its meta.duration is set).
${CLOSING}`;
}

const TOOLS = `- The message has <composition-now>: each element with its id, JSON Patch path, time and props. Trust it; get_composition only for what it cuts.
- Use element_params to find editable values and keys. For a visual element, x and y place its local anchorX and anchorY (pixels, centered by default) in its parent. Use edit_elements to set or key them.
- Add or remove elements and nested compositions: patch_composition. A new element goes in at /elements/- (the end) or /elements/<index>; an id in a path names one that exists. Change existing ones (props, start/end, keyframes): edit_elements. Each takes every change in one call.
- A composition marked sequence plays its parts in order: each part has dur, not start and end, and starts where the one before it ends. Insert a part at its place in the list, trim it with dur, and give what sits over a part (a subtitle, a strap, a cutaway, music) attach {"to": part id, "at": seconds into it} and dur instead of times; it moves with its part.`;
const CLOSING = `Do the whole request in as few calls as you can. Pass your reply (a line or two, in the person's language: what you made or changed) as reply on the last call. When the turn ends, lint renders what changed and sends back errors: fix them.`;

/** The standing instructions of an edit conversation: the elements a cut is made of, and the project's media. */
function editSystem(project: string, media: string): string {
  return `You edit the film of the MOGA project "${project}" from its footage, pictures and sound: shots in order, trims, cutaways, music and voice, subtitles and name straps. No motion design.
${TOOLS}
Elements (times in seconds on the clock of the composition that holds them; a shot or sound lasts from start to end):
- video {"id":"s1","type":"video","start":0,"end":3,"bleed":true,"props":{"src":"media/a.webm","in":0,"x":960,"y":540,"w":1920,"h":1080,"fit":"cover"}}: in = the second of the clip shown at its start. A video plays no sound: to hear it, add its file as audio with the same start, end and in.
- image: as video without in.
- audio {"id":"music","type":"audio","start":0,"end":12,"props":{"src":"media/m.mp3","in":0,"volume":1,"fadeIn":0,"fadeOut":0}}: volume 1 as recorded, about 0.25 under a voice; fadeIn and fadeOut in seconds. An element has one volume: for music that is low under a voice and full elsewhere, split it into pieces end to end, each in = the first piece's in + seconds since the music began. Music that ends with the film fades out (fadeOut about 1.5 on its last piece).
- text {"id":"sub1","type":"text","start":0,"end":3,"props":{"text":"…","x":960,"y":980,"fontSize":48,"color":"#ffffff","fontWeight":600,"shadow":true}}: a subtitle at the foot, a name strap at the lower left (x about 420, y about 900).
Later elements draw on top. Shots go end to end: each starts where the one before ends. Shortening a shot moves every later shot (and its sound) earlier by the same amount, start and end both, so no gap opens and each keeps its length (a ripple). E.g. shots 0–3, 3–6, 6–9 with the second cut by 1 s: 0–3, 3–5, 5–8. A cutaway is a picture on top for a stretch while the sound under it carries on. At b beats a minute a beat is 60/b s. Set meta.duration (add /meta/duration) to where the cut ends, except in a sequence, whose length follows from its parts.
Media in the project:
${media || '(none)'}
${CLOSING}`;
}

/** A restricted conversation's standing instructions. */
export function modeSystem(mode: ChatMode, project: string, about: { components: () => Components; media: () => string }): string {
  return mode === 'edit' ? editSystem(project, about.media()) : componentSystem(project, about.components());
}
