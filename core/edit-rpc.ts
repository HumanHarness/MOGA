// Editing a composition's elements and the library's items from the Studio: crop and trim, deleting the picked
// elements, nesting them in a composition of their own, renaming an item, writing a copy back over its original and
// reading a text item. The inputs the operation registry and the Studio's Hono client share for edit_elements,
// nest_elements, rename, update_original and read_item, and what each answers.
import { mappingInput } from './mapping-input.ts';
import { timeFields } from './timeline-rpc.ts';
import { formatFields } from './composition-rpc.ts';
import type { ComponentPackage } from './export-rpc.ts';
import type { ComponentSchema, Layer, Props } from './types.ts';

/** One element id, or a list of them that moves as one. */
export const UNIT = { anyOf: [{ type: 'string' }, { type: 'array', items: { type: 'string' }, minItems: 1 }] } as const;
/** One object, or a list of them. */
export const oneOrMany = <T extends object>(o: T) => ({ anyOf: [o, { type: 'array', items: o }] }) as const;
/** A layer's motion presets as set_motion takes them: a list, or null for its asset's. */
export const MOTION_LIST = {
  type: ['array', 'null'],
  items: {
    type: 'object',
    required: ['use'],
    properties: { use: { type: 'string' }, at: timeFields.time, by: { type: 'number' } },
    additionalProperties: false,
  },
} as const;

const { composition, time } = timeFields;

export const editInputs = {
  edit_elements: {
    type: 'object',
    required: ['composition'],
    properties: {
      composition,
      elements: {
        type: 'array',
        items: {
          type: 'object',
          required: ['element'],
          properties: {
            element: {
              type: 'string',
              description:
                'TSX Camera layer id or element id (timeline lists them). For JSON, "@camera" is the composition\'s camera, "<nested composition>@camera" that one\'s (props and keyframes only)',
            },
            name: {
              type: ['string', 'null'],
              description:
                'A new name for it, what people and the agent call it: in JSON unique in the composition; in TSX any text beside its id, which stays (displayName). null removes it',
            },
            mapping: mappingInput,
            props: {
              type: 'object',
              description:
                'Props to set, e.g. { x: 120, opacity: 0.8, text: "Hi" }. TSX Camera: key position with [{at,value:[x,y,z]}]. Use {orient:"path",target:null} to follow motion, {orient:null,target:[x,y,z]} to aim, or both null for manual rotation.',
            },
            start: time,
            end: time,
            dur: { ...time, description: 'In a sequence: how long this part lasts; later parts move with it' },
            motion: MOTION_LIST,
            keyframes: {
              type: 'object',
              description:
                'Per prop, its stops: { "opacity": [{ "t": 0, "v": 0 }, { "t": 0.4, "v": 1, "ease": "{md.sys.motion.spring.standard.effects.default}" }] }; ease may also be a bezier [0.4, 0, 0.2, 1] or "linear"; null clears',
            },
            order: { enum: ['front', 'forward', 'backward', 'back'] },
            into: { type: 'string', description: 'Nested composition id to move it into ("" the top)' },
            space: { enum: ['flat', 'shared', null], description: 'A nested composition only: "shared" puts its elements into the depth space it is in' },
            card: {
              type: ['string', 'null'],
              description:
                "The element whose card this one is part of (an element of the same group, most often the card's background): it travels, turns (rotate, tiltX, tiltY), scales and fades with that element as one plane, keeping its own place on it; null takes it off",
            },
          },
        },
      },
      align: oneOrMany({
        type: 'object',
        required: ['elements', 'edge'],
        properties: {
          elements: { type: 'array', items: UNIT, minItems: 1 },
          edge: { enum: ['left', 'center', 'right', 'top', 'middle', 'bottom'] },
          to: {
            type: 'string',
            description: 'frame (default), safe (the title-safe area lint checks, 5 % in from each edge), selection (their joint box) or an element id',
          },
        },
      } as const),
      distribute: oneOrMany({
        type: 'object',
        required: ['elements', 'axis'],
        properties: {
          elements: { type: 'array', items: UNIT, minItems: 2 },
          axis: { enum: ['horizontal', 'vertical'] },
          gap: { type: 'number', description: 'Pixels between neighbours' },
        },
      } as const),
      t: { ...time, description: 'When align and distribute measure the boxes' },
      script: { type: 'string', minLength: 1, description: 'A JavaScript body that changes many elements by a rule (see above)' },
    },
  },
  nest_elements: {
    type: 'object',
    required: ['composition', 'elements', 'name'],
    properties: {
      composition,
      elements: {
        type: 'array',
        minItems: 1,
        items: { type: 'string' },
        description:
          'The elements to move, by id or name; in a track composition, its clips (id or <track>/<clip>), from one track or several, or a track id for all of its clips',
      },
      name: { ...formatFields.name, description: 'The new composition' },
      id: {
        type: 'string',
        description: "The id of the element put in their place (default: the new composition's name)",
      },
    },
  },
  rename: {
    type: 'object',
    required: ['kind', 'from', 'to'],
    properties: {
      kind: { enum: ['composition', 'asset', 'component'] },
      from: { type: 'string', minLength: 1, description: 'Its name now (a component by its tag)' },
      to: { type: 'string', minLength: 1, description: 'Its new name' },
    },
  },
  update_original: {
    type: 'object',
    required: ['kind', 'name'],
    properties: { kind: { enum: ['composition', 'asset'] }, name: { type: 'string' }, message: { type: 'string' } },
  },
  read_item: {
    type: 'object',
    required: ['kind', 'name'],
    properties: { kind: { enum: ['rule', 'skill', 'code', 'component', 'element', 'composition'] }, name: { type: 'string', minLength: 1 } },
  },
} as const;

/** An element as an edit left it: where it is in the document and what it now holds. */
export type EditedElement =
  | { element: string; props?: Props; anim?: Layer['anim'] }
  | ({ element: string; name?: string; path?: string } & Partial<Pick<Layer, 'props' | 'start' | 'end' | 'motion' | 'anim'>>);
/** What a script changed, per element, and what it logged (ops/script.ts ScriptResult). */
export type ScriptRun = {
  changedIn?: Record<string, number>;
  changed: Record<string, Record<string, unknown>>;
  log?: string[];
  result?: unknown;
};
/** A text item as a document tab shows it. */
export type ItemText = {
  kind: string;
  name: string;
  title: string;
  format: 'markdown' | 'code';
  schema?: ComponentSchema;
  package?: ComponentPackage;
  files?: string[];
  language?: string;
  text: string;
  path?: string;
};

export type EditResults = {
  edit_elements: { elements: EditedElement[]; script?: ScriptRun };
  nest_elements: {
    composition: string;
    element: string;
    nested: string;
    moved: string[];
    start: number;
    end: number;
    /** A track composition's: the track the new clip is on, and the track added for it when the picked ones were busy. */
    track?: string;
    tracks?: string[];
  };
  rename: { kind: 'composition' | 'asset' | 'component'; from: string; to: string; updated: string[] };
  update_original: { project: string; name: string; version?: string };
  read_item: ItemText;
};
