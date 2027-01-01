import { inPageField } from './page-parts.ts';
import { timeFields } from './timeline-rpc.ts';
import type { Note, Where } from './types.ts';

/** The library item a note is on (ops/note-on.ts): every feedback operation takes it in place of composition. */
export const noteOnField = {
  type: 'string',
  description:
    'In place of composition: the library item the note is on, as kind:name: reference:<video path>, media:<picture or sound path>, component:<tag>, skill:<name>, rule:<id>, code:<id>',
} as const;

const subject = { composition: timeFields.composition, on: noteOnField } as const;
const reason = { enum: ['resolved', 'not_planned'], description: 'Why the person closed this discussion' } as const;
export const feedbackTags = {
  type: 'array',
  items: { type: 'string', minLength: 1 },
  description: 'Free text or symbols. No verdict, choice or taste rule is implied.',
} as const;
/** What a note or a reply points at besides its words (a person's @ and / in the Studio). */
const noteMentions = {
  type: 'array',
  items: { type: 'string' },
  description:
    "What else it points at (a person's @ in the Studio), each kind:id: element:<composition>/<id>, composition:<name>, note:<id>, example:<id>, reference:<path>, media:<path> (a picture is a reference the person attached: look { media } at it and match it); and skill:<name>, the skill the person asked to work with (a / in the Studio): read it (lookup skill:<name>) and follow it",
} as const;
/** An agent's words on a note: Markdown that cites what it means as the chat's replies do (agent/ref-material.ts
 * CITING), which the Studio draws as chips in the line (studio/features/thread-message.tsx). */
const said = (what: string) =>
  ({
    type: 'string',
    description: `${what}. Markdown; point at what you changed or mean in the words with a mention, which the Studio shows as a chip that opens it (do not write its name again beside it): <mention kind="element" composition="<composition>" id="<element id>"/>, <mention kind="composition" id="<name>"/>, <mention kind="asset" id="<name>"/>, <mention kind="media" id="<path>"/>, <mention kind="reference" id="<path>"/>, <mention kind="commit" id="<commit>"/>. Use only ids a tool answer gave you.`,
  }) as const;
const threadInputs = {
  judge_feedback: {
    type: 'object',
    required: ['composition', 'id', 'text'],
    properties: {
      composition: timeFields.composition,
      id: { type: 'string', minLength: 1 },
      version: { type: 'string', minLength: 1, description: 'Full version from history. Defaults to the current composition.' },
      text: { type: 'string', minLength: 1, description: 'Why you chose or judged this version' },
      tags: feedbackTags,
      selection: { enum: ['use', 'keep', 'pass'], description: 'A choice for this project, independent of the tags' },
    },
  },
  reply_note: {
    type: 'object',
    required: ['id', 'text'],
    properties: {
      ...subject,
      id: { type: 'string', description: 'Note id' },
      text: { ...said('The reply'), minLength: 1 },
      mentions: noteMentions,
    },
  },
  resolve_note: {
    type: 'object',
    required: ['id'],
    properties: { ...subject, id: { type: 'string' }, resolution: { type: 'string' }, commit: { type: 'string' } },
  },
  set_note_status: {
    type: 'object',
    required: ['id', 'status'],
    properties: { ...subject, id: { type: 'string' }, status: { enum: ['open', 'resolved'] }, reason },
  },
  tag_note: {
    type: 'object',
    required: ['id', 'tag'],
    properties: { ...subject, id: { type: 'string' }, tag: { type: 'string', minLength: 1 }, remove: { type: 'boolean', description: 'Remove just this tag' } },
  },
  seen_rebuilt: {
    type: 'object',
    required: ['id'],
    properties: { ...subject, id: { type: 'string', description: 'Note id' } },
  },
  review_note: {
    type: 'object',
    required: ['id', 'verdict'],
    properties: {
      ...subject,
      id: { type: 'string' },
      verdict: { enum: ['accepted', 'not_fixed'] },
      text: said('What is still wrong, or why it is fixed'),
      mentions: noteMentions,
    },
  },
} as const;

export type NoteThreadOperation = keyof typeof threadInputs;

export const noteInputs = {
  ...threadInputs,
  feedback_state: { type: 'object', properties: subject },
  hand_feedback: {
    type: 'object',
    properties: {
      composition: { ...timeFields.composition, description: 'Only the notes on this composition' },
      on: { ...noteOnField, description: 'Only the notes on this library item (kind:name)' },
      ids: { type: 'array', items: { type: 'string' }, description: 'Only these notes (one sent on its own)' },
      to: { type: 'string', enum: ['agents', 'chat'], description: 'agents (default): every agent; chat: the built-in agent only, in its chat' },
    },
  },
  edit_held_note: {
    type: 'object',
    required: ['id', 'text'],
    properties: {
      id: { type: 'string', description: 'The held note' },
      text: { type: 'string', minLength: 1, description: 'Its words now' },
      mentions: { type: 'array', items: { type: 'string' }, description: 'What its words point at now (as add_note mentions)' },
    },
  },
  list_feedback_tags: { type: 'object', properties: {} },
  list_notes: {
    type: 'object',
    properties: {
      composition: { ...timeFields.composition, description: 'Only the notes on this composition (default: every composition and library item)' },
      on: { ...noteOnField, description: 'Only the notes on this library item (kind:name)' },
      status: { enum: ['open', 'resolved'], description: 'Only open or only resolved notes (default: both)' },
      reason,
      tag: { type: 'string', description: 'Exact feedback tag' },
      q: { type: 'string', description: 'Words in feedback, its tags or replies' },
      unread: { type: 'boolean', description: 'Only notes with messages you have not read' },
      awaiting: { enum: ['person', 'agent'], description: "Only notes waiting for that side's move" },
    },
  },
  add_note: {
    type: 'object',
    required: ['text'],
    properties: {
      ...subject,
      t: { type: 'number', minimum: 0, description: 'Time in seconds (required with composition; with on, leave out for the whole item)' },
      to: { type: 'number', minimum: 0, description: 'End of the stretch the note is about (seconds); leave out for one moment.' },
      text: { type: 'string', minLength: 1, description: 'What the note says' },
      element: { type: 'string', description: 'The element (or nested composition) the note is about' },
      elements: { type: 'array', items: { type: 'string' }, description: 'The elements it is about, when several were picked together' },
      node: {
        type: 'string',
        description: "With element: one node of that layer's graph the note is about (its id in the layer), kept as a node target after the element's",
      },
      nodes: {
        type: 'array',
        items: { type: 'string' },
        description: "With element: several nodes of that layer's graph the note is about together (their ids in the layer), as node does for one",
      },
      track: { type: 'string', description: 'The track it is about: an asset name (every element showing it) or an inline element id' },
      keys: {
        type: 'array',
        items: {
          type: 'object',
          required: ['element', 'value', 't'],
          properties: {
            element: { type: 'string' },
            value: { type: 'string', description: "The value keyed (element_params' name)" },
            t: { type: 'number', description: "The keyframe's time, seconds from the element's start (may be negative or past end)" },
          },
        },
        description: 'Keyframes it is about, as move_keyframes names them: its time then follows them (docs/decisions/feedback.md §3)',
      },
      targets: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            element: { type: 'string', description: 'An element by its path from the composition: <composition>/<id>, <composition>/<nested>/<id>' },
            kind: { type: 'string', description: "The element's type when said (text, video …): one of another kind at that path is not it" },
            node: { type: 'string', description: 'A node by its path' },
            keys: { type: 'string', description: 'Keyframes of an element, by its path' },
            value: { type: 'string', description: "With keys: the value keyed (element_params' name)" },
            at: {
              type: 'array',
              items: { type: 'number' },
              description: "With keys: the keyframes' times on the element's own clock; none: the value as a whole",
            },
            region: {
              type: 'object',
              required: ['x', 'y', 'w', 'h'],
              properties: { x: { type: 'number' }, y: { type: 'number' }, w: { type: 'number', minimum: 0 }, h: { type: 'number', minimum: 0 } },
            },
          },
        },
        description:
          'What it is about, each one thing (docs/decisions/feedback.md §1, §2): an element, a node or keyframes by path, or a region. In place of element, elements, track, keys and region (which still work and become targets); list_notes answers each with whether it is gone or rebuilt.',
      },
      time: {
        type: 'object',
        properties: {
          from: { type: 'integer', minimum: 0, description: 'The element or keys target the time follows (its index)' },
          offset: { type: 'number', description: 'With from on an element: seconds on its own clock' },
          length: { type: 'number', minimum: 0, description: 'With from: the stretch, in seconds' },
          clock: { type: 'object', required: ['t'], properties: { t: { type: 'number', minimum: 0 }, to: { type: 'number', minimum: 0 } } },
        },
        description: "Where it sits in time, with targets: following one of them (from), or fixed on the composition's clock (clock). Default: clock at t..to.",
      },
      region: {
        type: 'object',
        required: ['x', 'y', 'w', 'h'],
        properties: { x: { type: 'number' }, y: { type: 'number' }, w: { type: 'number', minimum: 0 }, h: { type: 'number', minimum: 0 } },
        description: "A region drawn on the frame it is about (composition pixels; with on, the picture's or video's own pixels)",
      },
      inPage: inPageField,
      author: { type: 'string', description: 'Who wrote it (defaults to the caller)' },
      held: { type: 'boolean', description: "A person's note kept for a batch: no agent sees it until hand_feedback hands the batch over" },
      frame: {
        type: 'boolean',
        description:
          'Keep a picture of the frame as it is now with the note (a stretch: its first and last), rendered just after it is saved: what the person saw when writing. The Studio asks for it on what a person writes.',
      },
      refines: { type: 'string', description: 'The id of a vaguer note or example this one makes precise (an agent naming the asset a person meant)' },
      about: { type: 'string', description: 'The id of the change (commit) this feedback is about: a person writing on a step of the history' },
      tags: feedbackTags,
      verdict: { enum: ['good', 'bad'], description: 'good: keep doing this; bad: never again' },
      mentions: noteMentions,
    },
  },
} as const;

export type NoteTarget = { composition: string; on?: never } | { on: string; composition?: never };
export type AddNoteTarget =
  | { composition: string; on?: never; t: number }
  | { on: string; composition?: never; element?: never; elements?: never; track?: never };

export type ListedNote = Note & NoteTarget & { where?: Where; awaiting: 'person' | 'agent' | null; unread: number };
