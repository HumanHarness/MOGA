// Lite mode (DP8, experiment): a conversation for a small model that builds and changes a film from the project's
// components alone. It sends three of MOGA's operations (read a composition, add or remove with a patch, change
// elements), each with a schema cut to what placing components, keying what they expose and timing them needs, and a
// short system prompt that lists the components, so a turn reads a few thousand tokens instead of tens of thousands
// and has fewer ways to go wrong. Everything else (look, search, files, presets, taste, feedback) is out of reach.
import type { Components } from '../core/types.ts';

export const LITE_MODE = 'lite';
export type ChatMode = typeof LITE_MODE;
/** The operations a lite conversation sends, and nothing else. */
export const LITE = ['get_composition', 'patch_composition', 'edit_elements'];
const EASE = '{md.sys.motion.spring.standard.spatial.default}';

const time = { type: ['number', 'string'], description: 'Seconds on the clock of the composition that holds it' };
/** The schemas the model reads in lite mode, written for it; the operation still checks its own full one. */
const SCHEMAS: Record<string, { description: string; parameters: unknown }> = {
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

/** The function a lite conversation sends for an operation (undefined: not one it sends). */
export function liteFunction(name: string): { description: string; parameters: unknown } | undefined {
  return SCHEMAS[name];
}

/** An edit's input as the operation takes it: what the lite schema leaves out, filled in. The person asked for it, and
 * lite mode has no feedback for it to answer. */
export function liteInput(name: string, input: unknown): unknown {
  if (name !== 'edit_elements' && name !== 'patch_composition') return input;
  const o = input && typeof input === 'object' ? (input as Record<string, unknown>) : {};
  return { confidence: 'high', ...o };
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

/** The standing instructions of a lite conversation. */
export function liteSystem(project: string, components: Components): string {
  return `You build and change the film of the MOGA project "${project}" from its motion components. You have three tools.
- The message has <composition-now>: each element with its id, JSON Patch path, time and props. Trust it; get_composition only for what it cuts.
- Add or remove elements and nested compositions: patch_composition. Change existing ones (attrs, start/end, keyframes): edit_elements. Each takes every change in one call.
Components. A component is one element over the whole frame; its motion is built in. You choose its words, when it is on, and the keys:
{"id":"title","type":"component","start":0,"end":4.5,"props":{"tag":"title-card","x":960,"y":540,"w":1920,"h":1080,"attrs":{"title":"…"}}}
(x, y: the frame's centre, w, h: its size.) It leaves so it is gone at its end. Give it about 2 s plus reading time (1 s per 3 words or 6 Chinese characters); a lower third twice that. Keys on an attr marked *: in an element you add, its "anim" list, each move {"prop":"attr:<name>","from","to","at","dur"} (at: seconds from the element's start; "from" only on the first), e.g. "anim":[{"prop":"attr:active","from":-1,"to":0,"at":1,"dur":0.5},{"prop":"attr:active","to":1,"at":2.5,"dur":0.5}]; on an existing element, edit_elements keyframes. Change one attr with props {"attr:<name>": value}. Subtitles and lower thirds go over another element, on top; the other full-frame ones take turns.
${componentLines(components)}
A film of several parts: one nested composition per part, end to end, each {"id","type":"composition","start","end","transition":{"type":"fade","dur":0.4},"elements":[…]} (the first without transition); times inside count from its start. A film lasts until its last element ends (unless its meta.duration is set).
Do the whole request in as few calls as you can. Pass your reply (a line or two, in the person's language: what you made or changed) as reply on the last call. When the turn ends, lint renders what changed and sends back errors: fix them.`;
}
