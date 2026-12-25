// The timeline's operations (docs/decisions/timeline.md §5): their inputs as JSON Schemas, shared by the registry
// (ops/registry/timeline-edit.ts), the CLI, MCP and the Studio's typed Hono client (core/operation-rpc.ts rpcInputs).
// Every one takes the composition and base, the version the gesture started from (timeline.md §6): when another device
// or an agent changed what it reads since, it is refused instead of writing over that.
import { isGroup } from './core.ts';
import { MAX_HOLD } from './tsx-freeze.ts';
import { LABELS } from './labels.ts';
import type { Compiled, Layer } from './types.ts';
import { timeFields } from './timeline-rpc.ts';

/** A signed amount of time: seconds (-0.5), frames ("-12f") or beats ("2b"). */
const shift = {
  type: ['number', 'string'],
  pattern: '^\\s*-?\\d+(\\.\\d+)?\\s*[fbs]?\\s*$',
  description: 'How far, later (positive) or earlier (negative): seconds (-0.5), frames ("-12f") or beats ("2b", needs meta.bpm). Snapped to a whole frame.',
} as const;

/** Keyframes named one by one: an element's value (element_params' name) and its keyframe's moment. */
const KEYS = {
  type: 'array',
  minItems: 1,
  items: {
    type: 'object',
    required: ['element', 'value', 't'],
    properties: {
      element: { type: 'string', description: 'Element id or name' },
      value: { type: 'string', description: "The value's name, as element_params gives it" },
      t: { type: 'number', description: "The keyframe's moment, seconds from the element's start (below 0 when its start was trimmed past it)" },
    },
  },
} as const;

/** A point { x, y } in pixels. */
const point = <D extends string>(description: D) =>
  ({ type: 'object', required: ['x', 'y'], properties: { x: { type: 'number' }, y: { type: 'number' } }, description }) as const;

/** Read by the operations that name it, which compare a composition with `base` (othersSince, ops/history.ts). */
const own = {
  type: 'array',
  items: { type: 'string' },
  maxItems: 50,
  description: "Commits of the caller's own changes since base (the version each answered): what they changed is no reason to refuse",
} as const;

export const editFields = {
  composition: timeFields.composition,
  base: {
    type: 'string',
    description:
      'The version (a commit id, from history) the change was worked out on: if another device or an agent has changed what it reads since, it is refused and nothing is written. Leave it out to change the composition as it is now.',
  },
  elements: {
    type: 'array',
    items: { type: 'string' },
    minItems: 1,
    description: 'Element ids or names',
  },
} as const;

export const timelineEditInputs = {
  timeline_rows: {
    type: 'object',
    required: ['composition'],
    properties: { composition: timeFields.composition },
  },
  clip_stills: {
    type: 'object',
    required: ['src'],
    properties: {
      src: { type: 'string', minLength: 1, description: "A video under media/ or linked, as timeline_rows names a clip's file (src)" },
      height: { type: 'integer', minimum: 16, maximum: 256, default: 72, description: 'How high each still is, in pixels' },
      stills: {
        type: 'array',
        maxItems: 64,
        description:
          "Times of the file to make, from its ladder (core/clip-stills.ts): key: true for a key frame's own time (decoded alone), else a grid point decoded exactly. Left out: only the ladder (its key frames) and the picture's size.",
        items: {
          type: 'object',
          required: ['t'],
          additionalProperties: false,
          properties: { t: { type: 'number', minimum: 0 }, key: { type: 'boolean', default: false } },
        },
      },
    },
  },
  trim_elements: {
    type: 'object',
    required: ['composition', 'elements', 'edge'],
    properties: {
      ...editFields,
      edge: {
        enum: ['head', 'tail'],
        description:
          'Which end moves. head: where it starts, and what it shows from (in, for a video, sound or nested composition) moves with it, so what was on screen stays at its time; its keyframes stay at their times too. tail: where it ends.',
      },
      by: shift,
      to: {
        ...timeFields.time,
        description: 'Instead of by: the composition time that edge goes to (seconds, "80f" or "4b")',
      },
      ripple: {
        type: 'boolean',
        description:
          'Track compositions only, one element: what comes after it on every track that syncs (and its own) moves by as much, so no gap opens and nothing is covered. A head trim then keeps where the element starts and moves its end.',
      },
    },
  },
  move_elements: {
    type: 'object',
    required: ['composition', 'elements', 'by'],
    properties: {
      ...editFields,
      own,
      ifOrigin: { type: 'string', description: 'Only move elements in the TSX composition with this origin.' },
      by: { type: 'integer', description: 'Frames to move them by, signed: later (+) or earlier (-); their keyframes go with them' },
      track: { type: 'string', description: 'Track compositions only: the track they go to (its id)' },
      new_track: {
        type: 'integer',
        minimum: 0,
        description:
          "Track compositions only, instead of track: a new empty track at that place, counted from the bottom as add_track's at (0 under every track, the number of tracks on top), added in the same change and taking them",
      },
      ripple: {
        type: 'boolean',
        description:
          'Track compositions (TSX), one element: what came after it on its track, and on the tracks that sync, moves earlier by its length, closing the gap it leaves. Onto another track (the magnetic main track) it lands by along as given; on its own track with insert it is taken out and spliced back in (extract/splice-in): by is where it lands on the track as it was, so landing past its own end it lands its length earlier, and landing inside its own stretch it stays; on its own track without insert it does nothing more',
      },
      row: {
        type: 'string',
        description: 'Layer compositions, one element: the element whose row it goes into (drawn above it when moved up, below it when moved down)',
      },
      overwrite: { type: 'boolean', description: 'Track compositions, one element: take out what it lands on (trim what it covers in part)' },
      insert: {
        type: 'boolean',
        description: 'Track compositions, one element: push what is at or after where it lands later by its length, on its track and the tracks that sync',
      },
    },
  },
  delete_elements: {
    type: 'object',
    required: ['composition', 'elements'],
    properties: {
      ...editFields,
      cut: { type: 'boolean', description: 'Cut top-level layers. Returns fromVersion for paste_elements and refuses anything that cannot be pasted.' },
      ripple: {
        type: 'boolean',
        description:
          'Track compositions only: what comes after each on every track that syncs (and its own) moves earlier by its length, closing the gap it leaves (Shift+Delete).',
      },
    },
  },
  split_element: {
    type: 'object',
    required: ['composition', 'element', 'at'],
    properties: {
      composition: timeFields.composition,
      base: editFields.base,
      own,
      element: { type: 'string', description: 'Element id or name' },
      at: {
        ...timeFields.time,
        description: 'Where to cut, on the composition\'s clock (the playhead): strictly inside the element (seconds, "80f" or "4b")',
      },
    },
  },
  set_layers: {
    type: 'object',
    required: ['composition', 'elements'],
    properties: {
      ...editFields,
      off: { type: 'boolean', description: 'true: neither drawn nor heard, in the preview, renders and exports alike' },
      solo: { type: 'boolean', description: 'true: while any element of the same list is solo, only the solo ones are drawn and heard' },
      muted: { type: 'boolean', description: "true: its sound is not heard (a video's own, a sound's, a nested composition's)" },
      locked: { type: 'boolean', description: 'true: the timeline operations refuse to change it; it changes no frame' },
      label: {
        anyOf: [{ enum: [...LABELS] }, { type: 'null' }],
        description: "Its layer label colour on the timeline, one of the eight labels; null: its kind's own",
      },
    },
  },
  group_elements: {
    type: 'object',
    required: ['composition', 'elements'],
    properties: {
      ...editFields,
      elements: {
        ...editFields.elements,
        minItems: 1,
        description: 'The layers (ids or names) to hold in one group layer, at the top level of a layer composition',
      },
      name: { type: 'string', description: 'Its name, any text (default: 组 1, 组 2…); a TSX group gets an id of its own beside it' },
    },
  },
  ungroup_elements: {
    type: 'object',
    required: ['composition', 'group'],
    properties: { composition: editFields.composition, base: editFields.base, group: { type: 'string', description: 'The group layer (id)' } },
  },
  set_group: {
    type: 'object',
    required: ['composition', 'group'],
    properties: {
      composition: editFields.composition,
      base: editFields.base,
      group: { type: 'string', description: 'The group layer (id)' },
      name: { type: 'string', description: 'Its new name, any text (a TSX group keeps its id)' },
      label: { anyOf: [{ enum: [...LABELS] }, { type: 'null' }], description: 'Its label colour, one of the eight labels; null: the default' },
    },
  },
  set_track: {
    type: 'object',
    required: ['composition', 'tracks'],
    properties: {
      composition: editFields.composition,
      base: editFields.base,
      tracks: { type: 'array', items: { type: 'string' }, minItems: 1, description: 'The tracks (ids) to set, as a drag down a switch column picks them' },
      name: {
        type: 'string',
        description:
          'One track: its name, any text ("" takes it out, so it is called by its number); a TSX track keeps its id and writes this as its displayName',
      },
      off: { type: 'boolean', description: 'true: nothing on it is drawn or heard, in the preview, renders and exports alike' },
      solo: { type: 'boolean', description: 'true: while any track is solo, only what is on the solo tracks is drawn and heard' },
      muted: { type: 'boolean', description: 'true: nothing on it is heard (关闭原声)' },
      locked: { type: 'boolean', description: 'true: the timeline operations refuse to change what is on it' },
      sync: { type: 'boolean', description: 'false: ripples and inserts leave it alone (true, the default, takes the field out)' },
      label: {
        anyOf: [{ enum: [...LABELS] }, { type: 'null' }],
        description: "A TSX track's label colour on the timeline, one of the eight labels; null: none",
      },
      volume: {
        type: 'number',
        minimum: 0,
        maximum: 2,
        description:
          "A TSX track's fader: what is heard of every sound on it, multiplying each clip's own volume (keyed or not); 1, the default, takes it out; 0 is silent; 2 is +6 dB",
      },
    },
  },
  freeze_frame: {
    type: 'object',
    required: ['composition', 'element', 'at'],
    properties: {
      composition: { type: 'string', description: 'The composition (written in TSX)' },
      element: { type: 'string', description: 'The video element, by id' },
      at: { type: ['number', 'string'], description: 'The frame to hold: a time on the composition clock, seconds or frames ("48f")' },
      duration: { type: 'number', exclusiveMinimum: 0, maximum: MAX_HOLD, description: 'How long it is held, in seconds (default 2)' },
    },
  },
  add_captions: {
    type: 'object',
    required: ['composition'],
    properties: {
      composition: { type: 'string', description: 'The composition (written in TSX)' },
      elements: { type: 'array', items: { type: 'string' }, minItems: 1, description: 'The clips to caption, by id (default: every sound heard)' },
      from: { type: 'string', description: 'A track whose clips to caption, by id' },
      into: { type: 'string', description: 'A track (or group) of captions to make again: its texts are replaced, in the look of its first' },
      subtitles: {
        type: 'string',
        description: 'A subtitle file (.srt, .vtt, .ass, .ssa: media:<id> or its path) whose lines are placed as written, instead of a transcript',
      },
      at: {
        type: 'number',
        description: "With subtitles and no clips named: the second on the composition's clock its times count from (default 0)",
      },
    },
  },
  export_captions: {
    type: 'object',
    required: ['composition', 'track'],
    properties: {
      composition: { type: 'string', description: 'The composition (written in TSX)' },
      track: { type: 'string', description: 'The captions track, or in a layer composition the group of captions, by id' },
      format: { type: 'string', enum: ['srt', 'vtt'], description: 'srt (default) or vtt' },
      out: { type: 'string', description: 'The file to write (default out/<composition>-<track>.<format>)' },
    },
  },
  apply_look: {
    type: 'object',
    required: ['composition', 'from'],
    properties: {
      composition: { type: 'string', description: 'The composition the source text is in (written in TSX)' },
      from: { type: 'string', description: 'The text whose look is given' },
      scope: {
        type: 'string',
        enum: ['elements', 'track', 'tracks', 'project'],
        description: 'elements (named), track (its track or group), tracks (every track of only texts), project (every text; attrs required)',
      },
      elements: { type: 'array', items: { type: 'string' }, minItems: 1, description: 'With scope elements: the texts' },
      attrs: { type: 'array', items: { type: 'string' }, minItems: 1, description: 'Only these attributes (required with scope project)' },
      dry: { type: 'boolean', description: 'Count only, write nothing' },
    },
  },
  separate_audio: {
    type: 'object',
    required: ['composition', 'elements'],
    properties: {
      ...editFields,
      elements: { ...editFields.elements, description: 'Videos (ids or names) whose own sound becomes an element of its own' },
      track: {
        type: 'string',
        description:
          'Track compositions: the track the sounds go on (default: the first track below each video free over its time, else a new one right under it)',
      },
    },
  },
  slip_elements: {
    type: 'object',
    required: ['composition', 'elements', 'by'],
    properties: {
      ...editFields,
      by: { type: 'integer', description: 'Frames to slip by: positive shows the source from later on, negative from earlier' },
    },
  },
  paste_elements: {
    type: 'object',
    required: ['composition', 'elements'],
    properties: {
      composition: { ...editFields.composition, description: 'The composition the copies go into' },
      base: editFields.base,
      fromVersion: {
        type: 'string',
        minLength: 1,
        description: 'Read the source at this history commit (from timeline_rows or delete_elements cut). Use start for rows read before the first edit.',
      },
      from: { type: 'string', description: 'The composition the elements are in (default: the same one, as a duplicate)' },
      elements: { ...editFields.elements, description: 'Element ids or names to copy (top-level), keeping their times to each other' },
      at: {
        type: 'number',
        minimum: 0,
        description: 'Seconds where the earliest copy starts (default: where the last of them ends, as ⌘D duplicates)',
      },
      track: { type: 'string', description: 'Track compositions: the track every copy goes on (default: each its own track, when the target has it)' },
      overwrite: {
        type: 'boolean',
        description: 'Track compositions: a copy that lands on others of its track takes out what it covers (trims, cuts in two)',
      },
      free: {
        type: 'boolean',
        description:
          'Track compositions: a copy that lands on others of its track goes up to the nearest track free at its time, onto a new track on top when none is; nothing is covered (the Studio pastes so)',
      },
      insert: {
        type: 'boolean',
        description:
          'Track compositions (TSX), one element: the copy pushes what is at or after where it lands later by its length, on its track and the tracks that sync (cutting in two what it lands inside)',
      },
    },
  },
  add_elements: {
    type: 'object',
    required: ['composition', 'items', 'start'],
    properties: {
      composition: editFields.composition,
      base: editFields.base,
      items: {
        type: 'array',
        minItems: 1,
        items: {
          type: 'object',
          properties: {
            kind: { enum: ['text', 'shape', 'adjustment', 'composition'], description: 'A new element of a kind (composition: an empty one, nested)' },
            media: { type: 'string', description: 'A media id of the project: a video, picture or sound' },
            composition: { type: 'string', description: 'A composition of the project to nest' },
            package: {
              type: 'string',
              description:
                'A shared layer of an imported layer package (TSX compositions): "@scope/name", or "@scope/name/<component>" when it holds several. It plays for its own length with its keyframes (hub_import brings it in first)',
            },
          },
        },
      },
      layout: { enum: ['after', 'stack'], description: 'after (default): each where the one before ends; stack: all at start' },
      start: { type: 'number', minimum: 0, description: 'Seconds where they start (the playhead, the drop time)' },
      end: { type: 'number', description: 'Seconds where a new element of a kind ends (default 3 s after start)' },
      text: { type: 'string', description: 'A new text says this (default "Text")' },
      track: {
        type: 'string',
        description: 'Track compositions: the track they go on (default the top unlocked one); up to a free one when it is taken, unless overwrite or insert',
      },
      new_track: {
        type: 'integer',
        minimum: 0,
        description:
          "Track compositions, instead of track: they go on a new track added at that place in the same change, counted from the bottom as add_track's at; with layout stack, one new track each, the first lowest",
      },
      overwrite: {
        type: 'boolean',
        description:
          'Track compositions (TSX), layout after: each takes out what it lands on (trims what it covers in part, cuts in two what it covers in the middle)',
      },
      insert: {
        type: 'boolean',
        description:
          'Track compositions (TSX), layout after: each pushes what is at or after where it lands later by its length, on its track and the tracks that sync (cutting in two what it lands inside)',
      },
      row: { type: 'string', description: 'Layer compositions: the element they go just above (default on top)' },
    },
  },
  transform_elements: {
    type: 'object',
    required: ['composition', 'elements', 'at'],
    properties: {
      composition: editFields.composition,
      base: editFields.base,
      own,
      elements: editFields.elements,
      at: { type: 'number', minimum: 0, description: 'Composition seconds: the moment changed (the playhead)' },
      move: point('Frame pixels to move by'),
      scale: { type: 'number', exclusiveMinimum: 0, description: 'A factor to scale by, around pivot' },
      stretch: {
        type: 'object',
        properties: { x: { type: 'number', exclusiveMinimum: 0 }, y: { type: 'number', exclusiveMinimum: 0 } },
        additionalProperties: false,
        description: 'Factors to stretch each element by along its own x and y (its scaleX and scaleY), around pivot: a side handle of the transform box',
      },
      rotate: {
        anyOf: [
          { type: 'number' },
          { type: 'object', properties: { x: { type: 'number' }, y: { type: 'number' }, z: { type: 'number' } }, additionalProperties: false },
        ],
        description:
          "Degrees to turn by (clockwise), around pivot. Or, for a TSX composition's element in depth as the preview's rotation rings turn it, { x, y, z }: degrees added to its own rotateX, rotateY and rotate where they are written (it turns about its anchor and originZ); goes alone",
      },
      pivot: point('Frame pixels scale and rotate go around (default: each element’s own anchor)'),
      anchor: point('One element: its anchor’s new place in its own pixels; it does not move on the frame'),
      spaces: {
        type: 'object',
        additionalProperties: { type: 'array', items: { type: 'number' }, minItems: 6, maxItems: 6 },
        description:
          'By element: the map [a, b, c, d, e, f] from the space its x and y are in to frame pixels (a preview renderer’s box says it; a camera’s at its depth): move and pivot are worked out in it. Default: the frame’s own',
      },
      size: {
        type: 'object',
        required: ['w', 'h'],
        properties: { w: { type: 'number' }, h: { type: 'number' } },
        description: 'With anchor, for an element that sizes itself (a text): its size as drawn, whose centre its anchor is now',
      },
      each: {
        type: 'object',
        additionalProperties: {
          type: 'object',
          properties: {
            move: point('Frame pixels to move by'),
            scale: { type: 'number', exclusiveMinimum: 0 },
            stretch: {
              type: 'object',
              properties: { x: { type: 'number', exclusiveMinimum: 0 }, y: { type: 'number', exclusiveMinimum: 0 } },
              additionalProperties: false,
            },
            rotate: { type: 'number' },
            pivot: point('Frame pixels its scale, stretch and rotate go around'),
          },
          additionalProperties: false,
        },
        description:
          "By element: its own move, scale, stretch (a TSX composition's), rotate and pivot, in place of the shared ones, as the Studio's fit to frame sizes each picked element by its own size; not with anchor, shift or rotate by x, y and z",
      },
      shift: {
        type: 'object',
        properties: { x: { type: 'number' }, y: { type: 'number' }, z: { type: 'number' } },
        additionalProperties: false,
        description:
          "A TSX composition's element in depth: px added to its own x, y and z where they are written (the space of the layers it follows), as the preview's axis handles drag it along one axis; goes alone",
      },
    },
  },
  add_track: {
    type: 'object',
    required: ['composition'],
    properties: {
      composition: editFields.composition,
      base: editFields.base,
      at: {
        type: 'integer',
        minimum: 0,
        description: 'Where it goes, counted from the bottom: 0 under every track, the number of tracks (the default) on top',
      },
      name: { type: 'string', description: 'Its name, any text (left out: called by its number); a TSX track gets an id of its own beside it' },
    },
  },
  move_track: {
    type: 'object',
    required: ['composition', 'track', 'to'],
    properties: {
      composition: editFields.composition,
      base: editFields.base,
      track: { type: 'string', description: 'The track (id) to move; what is on it goes with it' },
      to: { type: 'integer', minimum: 0, description: 'Its place after the move, counted from the bottom (0: the bottom track)' },
    },
  },
  close_gaps: {
    type: 'object',
    required: ['composition', 'track'],
    properties: {
      composition: editFields.composition,
      base: editFields.base,
      track: { type: 'string', description: 'The track (id) whose gaps close' },
      at: {
        ...timeFields.time,
        description:
          'A time inside the gap to close, on the composition\'s clock (seconds, "80f" or "4b"); left out: every gap on the track, from the start of the composition to its last clip',
      },
    },
  },
  insert_gap: {
    type: 'object',
    required: ['composition', 'at', 'length'],
    properties: {
      composition: editFields.composition,
      base: editFields.base,
      at: { ...timeFields.time, description: 'Where the gap opens, on the composition\'s clock (seconds, "80f" or "4b")' },
      length: { ...timeFields.time, description: 'How long the gap is (seconds, "30f" or "2b"), at least a frame' },
      track: { type: 'string', description: 'The track (id) it opens on, with every track that syncs; left out: the bottom track' },
    },
  },
  delete_track: {
    type: 'object',
    required: ['composition', 'track'],
    properties: {
      composition: editFields.composition,
      base: editFields.base,
      track: { type: 'string', description: 'The track (id) to delete, with everything on it' },
    },
  },
  move_keyframes: {
    type: 'object',
    required: ['composition', 'keys', 'by'],
    properties: {
      composition: timeFields.composition,
      base: editFields.base,
      keys: KEYS,
      by: { type: 'integer', description: 'Frames to move them by, signed: later (+) or earlier (-)' },
      copy: { type: 'boolean', description: 'Copies them there instead (Alt+drag): the keyframes moved from stay too' },
    },
  },
  paste_keyframes: {
    type: 'object',
    required: ['composition', 'keys', 'at'],
    properties: {
      composition: timeFields.composition,
      base: editFields.base,
      keys: {
        type: 'array',
        minItems: 1,
        items: {
          type: 'object',
          required: ['element', 'value', 't', 'v'],
          properties: {
            element: KEYS.items.properties.element,
            value: KEYS.items.properties.value,
            t: { type: 'number', description: "Where it was copied from, seconds on the composition's clock: the keyframes keep their distances" },
            v: { description: 'Its value, as element_params gives a stop' },
            ease: { description: 'The curve into it, as element_params gives a stop (left out: the default)' },
          },
        },
      },
      at: { type: 'number', description: "Where the earliest goes, seconds on the composition's clock (the playhead)" },
      elements: {
        type: 'array',
        items: { type: 'string' },
        description: 'Element ids or names to paste them onto, each taking every value copied (left out: each to the element it came from)',
      },
    },
  },
  delete_keyframes: {
    type: 'object',
    required: ['composition', 'keys'],
    properties: { composition: timeFields.composition, base: editFields.base, keys: KEYS },
  },
  ease_keyframes: {
    type: 'object',
    required: ['composition', 'keys', 'ease'],
    properties: {
      composition: timeFields.composition,
      base: editFields.base,
      keys: KEYS,
      ease: {
        description:
          'The ease into each of them: "linear", a cubic bezier [x1, y1, x2, y2] as in a speed curve, or a spring token such as "{md.sys.motion.spring.standard.spatial.default}"',
        anyOf: [
          { type: 'string', minLength: 1 },
          { type: 'array', items: { type: 'number' }, minItems: 4, maxItems: 4 },
        ],
      },
    },
  },
} as const;

/** An element's window after a timeline operation, in seconds of the composition (in: seconds of its source). */
export type TimedElement = {
  element: string;
  start: number;
  end: number;
  in?: number;
};

/** A clip on a timeline row: its element, kind, own label colour and the composition it shows (drawn by them on a
 * track, where any kind goes on any track), and its window in seconds. */
/** A clip on a track: its kind and label colour, the composition it shows, whether it can be heard (its own sound) and
 * is muted, and its window. */
export type RowClip = {
  /** A track composition's clip: how many of its values have keyframes, and how many there are (its keyframe chip). */
  keys?: LayerSwitches['keys'];
  /** A track composition in TSX: the clip's element as its layer row would carry it (TimelineRow.tsx), for the
   * keyframe rows it opens under its track. */
  tsx?: TimelineRow['tsx'];
  /** A track composition in TSX: the nodes written inside the clip (a layer's shapes and effects, a sound's effects),
   * in the order written, each by its path and tag and whether it has keyframes, opened as groups under the clip's own
   * keyframe rows (docs/decisions/timeline.md#keyframe-rows). */
  nodes?: { id: string; tag: string; keyed: boolean }[];
  src?: string;
  /** A track composition's image clip: its file, a project path, drawn along it under its name. */
  picture?: string;
  /** A track composition's text clip: its words (a literal value only), drawn under its name. */
  text?: string;
  element: string;
  name?: string;
  type: string;
  label?: string;
  composition?: string;
  sound?: boolean;
  muted?: boolean;
  /** Hidden by itself (its own `off`, set_layers), whatever its track shows. */
  off?: boolean;
  start: number;
  end: number;
  /** A nested composition's whole length where it would play, in seconds of this one: the part it shows is start to
   * end, the rest is drawn paler (docs/decisions/timeline.md#clips). Not when it loops. */
  source?: { start: number; end: number };
  /** Where a video holds one frame, in seconds of this composition: all of a clip at speed 0, and past the end of its
   * file, where its last frame stays (docs/decisions/media.md#freeze). Drawn hatched and marked as a still frame. */
  holds?: { start: number; end: number }[];
  /** A video's file under it: the second of its file shown at the clip's start and how many of them play a second
   * (its speed), for the stills drawn along it (docs/decisions/timeline.md#stills). Not when a time expression drives it. */
  plays?: { from: number; speed: number };
  /** A sound's or a video's own sound, to draw its waveform (docs/decisions/timeline.md#clips): its file (`waveform`
   * reads its peaks), the second of the file the clip's start plays, the speed it plays at, and its volume (a gain, 1
   * as recorded), keyed or not, keys at seconds from the clip's start. Not when its speed or time is keyed. */
  wave?: { src: string; offset: number; speed: number; volume?: number | { at: number; value: number }[] };
};
/** A nested composition's `source` (RowClip) when it starts at `at` s: where its own time 0 and its end fall. */
export const sourceOf = (el: Layer, at: number, nested: Compiled['nested']): Pick<RowClip, 'source'> => {
  const n = typeof el.props?.composition === 'string' && !el.props?.loop ? nested?.[el.props.composition] : undefined;
  if (!n || isGroup(el)) return {};
  const rate = Number(el.props?.rate ?? 1);
  const start = at - Number(el.props?.in ?? 0) / rate;
  return { source: { start, end: start + n.frames / n.meta.fps / rate } };
};
/** A JSON video element's RowClip.plays: its file from `in` s at `rate`. */
export const playsOf = (el: Layer): NonNullable<RowClip['plays']> => ({ from: Number(el.props?.in ?? 0) || 0, speed: Number(el.props?.rate ?? 1) || 1 });
/** A layer's switches and colour as the timeline row header draws them (docs/decisions/timeline.md#row-header). */
export type LayerSwitches = {
  off?: boolean;
  solo?: boolean;
  muted?: boolean;
  locked?: boolean;
  label?: string;
  composition?: string;
  sound?: boolean;
  inline?: boolean;
  /** Its keyframes: how many of its values have them, and how many there are in all (the keyframe chip). */
  keys?: { values: number; frames: number };
  /** The group layer it is in (TimelineRows.groups). */
  group?: string;
};
/** A row of the timeline panel, top first: a track (its number from the bottom, its switches) or, in a layer
 * composition, one element. */
export type TimelineRow = {
  id: string;
  label: string;
  name?: string;
  off?: boolean;
  solo?: boolean;
  muted?: boolean;
  locked?: boolean;
  sync?: boolean;
  /** A TSX track's fader (1 when not written): what is heard of every sound on it. */
  volume?: number;
  /** A layer composition's row: its element's kind, switches and colour. */
  layer?: { type: string } & LayerSwitches;
  /** A TSX composition's row: its path of ids from the composition (what element_params takes), its tag, its
   * children's ids in the order written, and whether any of its attributes has keyframes. Under a camera (one in its
   * container) a layer is in depth or flat (`fixed`), the timeline's 3D switch; `parent` is the layer beside it that it
   * follows (docs/decisions/camera.md, points 5 and 6). */
  tsx?: {
    path: string;
    tag: string;
    children: string[];
    keyed: boolean;
    depth?: 'in' | 'flat';
    parent?: string;
    /** Composition frame ranges [start,end) during which this camera films. */
    filming?: [number, number][];
    blur?: { off: boolean; own: boolean };
  };
  clips: RowClip[];
};
/** The timeline panel's view of a composition: the version it was read at (base for the operations it sends), how it
 * lays out, and its rows. */
export type TimelineRows = {
  version: string | null;
  layout: 'tracks' | 'layers';
  fps: number;
  duration: number;
  rows: TimelineRow[];
  /** A layer composition's group layers; their members' rows name them (layer.group) and are side by side. */
  groups?: { id: string; name: string; label?: string }[];
  /** A TSX composition's markers (<Marker>, at in seconds), for the ruler. */
  markers?: { id: string; at: number; text: string }[];
};

/** A video's stills along a timeline clip (clip_stills): its ladder and picture size, or the stills made. */
export type ClipStillsResult = {
  src: string;
  duration: number;
  width: number;
  height: number;
  /** its key frames' times, seconds from its first frame (with no stills asked) */
  keys?: number[];
  lastFrame?: number;
  /** its frame rate when every frame is a key frame. Use keys when present for variable timing. */
  intra?: number;
  /** the stills there are of those asked, each a WebP under out/strips/: a time not among them is asked again later */
  stills: { t: number; file: string }[];
};

export type TimelineEditResults = {
  timeline_rows: TimelineRows;
  clip_stills: ClipStillsResult;
  trim_elements: { elements: TimedElement[]; moved?: TimedElement[] };
  set_layers: { elements: string[] };
  set_track: { tracks: string[] };
  group_elements: { group: string; elements: string[] };
  ungroup_elements: { elements: string[] };
  set_group: { group: string };
  freeze_frame: { element: string; start?: number; end?: number; later: string | null };
  add_captions: {
    tracks: { track: string; lines: number }[];
    start?: number;
    untranscribed?: string[];
    /** with subtitles: the format read (srt, vtt, ass) */
    format?: string;
    /** with subtitles: what of the file was not carried over (an ASS file's look, inline italic or bold, lines skipped) */
    left_out?: string[];
  };
  apply_look: {
    texts: number;
    changed: number;
    compositions: { composition: string; texts: number; changed: number }[];
    locked?: { composition: string; element: string }[];
    dry?: true;
  };
  export_captions: { out: string; lines: number; skipped?: number };
  separate_audio: { elements: string[]; added: string[]; tracks?: string[] };
  slip_elements: { elements: { element: string; in: number }[] };
  paste_elements: { elements: TimedElement[]; removed?: string[]; moved?: TimedElement[] };
  add_elements: { elements: TimedElement[]; compositions?: string[]; tracks?: string[]; removed?: string[]; moved?: TimedElement[] };
  transform_elements: { elements: string[] };
  add_track: { track: string; tracks: string[] };
  move_track: { tracks: string[] };
  delete_track: { tracks: string[]; removed: string[] };
  close_gaps: { moved: TimedElement[] };
  insert_gap: { moved: TimedElement[] };
  split_element: { elements: TimedElement[]; added: string };
  delete_elements: { elements: string[]; fromVersion?: string; moved?: TimedElement[] };
  move_elements: { elements: TimedElement[]; tracks?: string[]; removed?: string[]; moved?: TimedElement[] };
  move_keyframes: { keys: number };
  paste_keyframes: { keys: number };
  delete_keyframes: { keys: number };
  ease_keyframes: { keys: number };
};
