// Talking in a conversation: a message sent while the agent answers (and taken back), an answer to what the agent asked,
// how full its context is, an orchestrator's assignment resolved, a note marked read, and a Studio window saying where it
// is. The inputs the operation registry and the Studio's Hono client share for chat_send, withdraw_message, answer_agent,
// chat_context, resolve_assignment, mark_read and presence_set, and what each answers.
import { inPageField } from './page-parts.ts';
import { CHAT_REF_KINDS } from './chat-ref.ts';
import { ENGINE, MODEL, PROVIDER, type ContextUsage, type Message } from './chat-rpc.ts';
import { noteOnField } from './note-rpc.ts';
import { renderFields } from './render-rpc.ts';
import { timeFields } from './timeline-rpc.ts';
import type { PromptParts } from './types.ts';

/** The orchestrator an assignment operation names; none: the one of an agent outside MOGA (over MCP), which hands out
 * work itself and waits for the reports with wait_assignments. */
export const ORCH = {
  type: 'string',
  description: 'The orchestrator chat. Leave it out when you, the agent calling, hand out the work yourself: you get an orchestrator of your own.',
} as const;
/** Where a Studio window is: the composition, its picked elements and the playhead. */
const where = {
  type: 'object',
  properties: {
    composition: { type: 'string' },
    elements: { type: 'array', items: { type: 'string' }, maxItems: 200 },
    t: { type: 'number', minimum: 0 },
  },
} as const;

/** What a message @-mentions (chat_send, prompt_preview). */
export const REFS = {
  type: 'array',
  items: {
    type: 'object',
    required: ['kind', 'id'],
    properties: {
      kind: { enum: CHAT_REF_KINDS },
      id: { type: 'string' },
      scene: { type: 'string' },
      composition: { type: 'string', description: 'For a note: the composition it is on' },
      label: { type: 'string' },
      focus: { type: 'boolean', description: 'The tab the person had open when writing' },
      node: { type: 'string', description: "With kind layer: one node of the layer's graph (its id in the layer)" },
      param: { type: 'string', description: 'With node: one of its values (its attribute)' },
    },
  },
} as const;
/** What a message quotes (chat_send, prompt_preview). */
export const QUOTES = {
  type: 'array',
  items: {
    type: 'object',
    required: ['kind'],
    properties: {
      kind: { enum: ['message', 'moment', 'example', 'note'] },
      message: { type: 'string' },
      excerpt: { type: 'string' },
      composition: { type: 'string' },
      on: { type: 'string', description: 'For a note on a library item: kind:name' },
      t: timeFields.t,
      to: timeFields.t,
      region: { type: 'object', properties: { x: { type: 'number' }, y: { type: 'number' }, w: { type: 'number' }, h: { type: 'number' } } },
      inPage: inPageField,
      layers: { type: 'array', items: { type: 'string' } },
      nodes: { type: 'array', items: { type: 'string' }, description: 'Nodes of those layers it is about, each layer/node' },
      track: { type: 'string' },
      keys: {
        type: 'array',
        items: {
          type: 'object',
          required: ['keys', 'value'],
          properties: { keys: { type: 'string' }, value: { type: 'string' }, at: { type: 'array', items: { type: 'number' } } },
        },
        description: "A moment's keyframes, each by its element's path and value (feedback targets): the prompt shows them as <keys>",
      },
      id: { type: 'string' },
    },
  },
} as const;

export const chatTurnInputs = {
  chat_send: {
    type: 'object',
    required: ['chat', 'text'],
    properties: {
      chat: { type: 'string' },
      text: { type: 'string' },
      skill: { type: 'string', pattern: '^[a-z0-9-]{1,64}$' },
      engine: ENGINE,
      model: MODEL,
      provider: PROVIDER,
      refs: REFS,
      quotes: QUOTES,
      background: renderFields.background,
      queue: {
        type: 'boolean',
        description:
          'While the agent is still answering: wait for a turn of its own once this one ends. Without it, the message steers the turn: the agent reads it before its next step and goes on with it.',
      },
      message: {
        type: 'string',
        description:
          'The id the message keeps. A conversation that already answered a message with it (a finished reply) answers that reply and runs no turn (a request from another device delivered again); one left unanswered by a process that stopped runs again.',
      },
      confirm: {
        type: 'string',
        description:
          'The id of an earlier message to this chat whose outcome is unknown (get_chat: state "unknown"): you have read the conversation and its commits, and it is to run again. Without it, chat_send to such a chat answers the error ask/unknown. With empty text only that message runs.',
      },
      stream: {
        type: 'boolean',
        description:
          'Over HTTP: answer with the reply as it is made, as an AI SDK UI message stream (server-sent events: text parts, and a tool part per MOGA operation the agent runs). Elsewhere it is ignored.',
      },
    },
  },
  withdraw_message: { type: 'object', required: ['chat', 'message'], properties: { chat: { type: 'string' }, message: { type: 'string' } } },
  answer_agent: {
    type: 'object',
    required: ['chat', 'ask', 'allow'],
    properties: {
      chat: { type: 'string' },
      ask: { type: 'string', description: 'The id of the question (an ask event of chat_send).' },
      allow: { type: 'boolean', description: 'For questions: true when answered, false to skip them all (the agent then decides for itself).' },
      answers: {
        type: 'object',
        additionalProperties: { type: 'string' },
        description:
          "For questions: each question's text → the labels picked (several comma-separated) or the person's own words. A question left out was skipped.",
      },
    },
  },
  chat_context: { type: 'object', properties: { chat: { type: 'string' }, engine: ENGINE, model: MODEL, provider: PROVIDER } },
  prompt_preview: {
    type: 'object',
    properties: {
      chat: { type: 'string', description: 'The conversation the message goes to: a quoted message is read from it' },
      composition: { type: 'string', description: 'The composition the message is about, when there is no chat yet' },
      refs: REFS,
      quotes: QUOTES,
    },
  },
  resolve_assignment: {
    type: 'object',
    required: ['chat'],
    properties: { orchestrator: ORCH, chat: { type: 'string' }, reopen: { type: 'boolean' } },
  },
  mark_read: {
    type: 'object',
    properties: {
      ids: { type: 'array', items: { type: 'string' }, description: 'The notes' },
      composition: { ...timeFields.composition, description: 'Every note on this composition' },
      on: { ...noteOnField, description: 'Every note on this library item (kind:name)' },
      all: { type: 'boolean', description: 'Every note in the project' },
      unread: { type: 'boolean', description: 'Mark them unread instead' },
    },
  },
  presence_set: {
    type: 'object',
    required: ['id'],
    properties: {
      id: { type: 'string', pattern: '^[A-Za-z0-9_-]{1,64}$' },
      name: { type: 'string', maxLength: 80 },
      state: { type: 'string', enum: ['here', 'looking', 'editing'] },
      where,
      gone: { type: 'boolean' },
    },
  },
} as const;

/** How a participant is on the project: here, looking at something, writing, or not heard from (away). */
export type PresenceState = 'here' | 'looking' | 'editing' | 'away';
/** A Studio window (a person) or an agent on the project (presence, presence_set). */
export type Participant = {
  id: string;
  kind: 'person' | 'agent';
  name: string;
  client?: string;
  chat?: string;
  /** on another device of the project's live sync: its name */
  device?: string;
  state: PresenceState;
  where?: { composition?: string; elements?: string[]; t?: number };
};
/** An orchestrator's assignment, and where it is now. */
export type AssignmentState = { chat: string; title: string; status: 'working' | 'idle' | 'error' | 'resolved' };

export type ChatTurnResults = {
  /** Sent: the person's message as the conversation keeps it (a reply comes, or it steers or waits for the running
   * turn); away: the conversation's home device runs it, and here it waits. With stream over HTTP the reply comes as an
   * AI SDK UI message stream, not JSON. */
  chat_send: { chat: string; reply: Message } | { chat: string; waiting: string; home: string } | { readonly stream: ReadableStream<unknown> };
  withdraw_message: { withdrawn: string };
  answer_agent: { answered: string; allow: boolean; answers?: Record<string, string> };
  chat_context: ContextUsage;
  /** parts: each quoted moment's words cut into what they are about (null for a quote that is one thing); also: what every
   * message carries by itself (the composition as it is now, or the project when it is on none). */
  prompt_preview: { quotes: string[]; refs: string[]; parts: (PromptParts | null)[]; also: string };
  resolve_assignment: AssignmentState;
  mark_read: { marked: number; unread: boolean };
  presence_set: Participant[];
};
