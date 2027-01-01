// Conversations as the Studio keeps them: the skills a message can name, the engines and models a conversation can
// answer with, the chats themselves (list, open, start, rename, delete, stop) and a composition's lint. The inputs the
// operation registry and the Studio's Hono client share for lint, list_agent_models, list_engines, list_skills,
// list_chats, get_chat, new_chat, rename_chat, delete_chat and stop_chat, and the Studio's view of what each answers.
import type { ComparisonSource } from './history.ts';
import type { Ref } from './chat-ref.ts';
import type { Keys } from './feedback-targets.ts';
import type { InPage } from './page-parts.ts';
import type { Region } from './frame-rpc.ts';
import { renderFields } from './render-rpc.ts';
import { timeFields } from './timeline-rpc.ts';

/** Who answers a conversation. */
export const ENGINE = {
  enum: ['api', 'claude', 'codex', 'deepseek'],
  description:
    'api: a model service on your own key (provider; the one set up with set_provider without it); claude: Claude Code on its login (a Claude subscription, or an API key); codex: Codex on its login (ChatGPT, or an API key); deepseek: DeepSeek on OpenCode Go',
} as const;
export const MODEL = {
  type: 'string',
  description: "The model to answer with from here on, an id list_agent_models gives (the engine's default without it)",
} as const;
export const PROVIDER = {
  type: 'string',
  description: 'The api engine: the model service to answer with (one with a key; list_agent_models); the one set_provider made active without it',
} as const;

/** Each input is an object of its own: the registry adds message, feedback and basis to the input of an operation that
 * changes the project. */
export const chatStoreInputs = {
  lint: {
    type: 'object',
    properties: { composition: timeFields.composition, lang: renderFields.lang, render: { type: 'boolean', default: true } },
  },
  list_agent_models: {
    type: 'object',
    properties: {
      q: { type: 'string', description: 'Only models whose id or name contains these words' },
      engine: { enum: ['api', 'claude', 'codex'], description: 'Only this engine' },
    },
  },
  list_engines: { type: 'object', properties: {} },
  list_skills: { type: 'object', properties: {} },
  list_chats: { type: 'object', properties: {} },
  get_chat: { type: 'object', required: ['id'], properties: { id: { type: 'string' } } },
  new_chat: {
    type: 'object',
    properties: {
      engine: ENGINE,
      model: MODEL,
      provider: PROVIDER,
      composition: timeFields.composition,
      title: { type: 'string' },
      mode: {
        enum: ['compose', 'edit', 'orchestrate'],
        description:
          'Experiment, for a small model (DeepSeek or a provider key): only get_composition, element_params, put_composition and edit_elements, with a short system prompt. compose lists the motion components (place them, key what they expose, time them); edit lists the media (shots, trims, cutaways, music, subtitles; no code, shapes or motion). orchestrate makes an orchestrator: it reads the project but edits nothing itself; it hands work to assignments (create_assignment), chats of their own in the mode that fits, which run at once and report back to it',
      },
    },
  },
  rename_chat: { type: 'object', required: ['id', 'title'], properties: { id: { type: 'string' }, title: { type: 'string', minLength: 1 } } },
  delete_chat: { type: 'object', required: ['id'], properties: { id: { type: 'string' } } },
  stop_chat: { type: 'object', required: ['id'], properties: { id: { type: 'string' } } },
} as const;

/** What lint found: each issue's rule, how bad it is, what it says, the fix, and the element it is on. */
export type Lint = {
  errors: number;
  warnings: number;
  reviews?: number;
  issues: { rule: string; severity: 'error' | 'warn' | 'review'; message: string; fix: string; element?: string; t?: number; [k: string]: unknown }[];
};
export type Quote =
  | { kind: 'message'; message: string; excerpt?: string }
  | {
      kind: 'moment';
      composition: string;
      t: number;
      to?: number;
      region?: Region;
      inPage?: InPage[];
      layers?: string[];
      nodes?: string[];
      track?: string;
      keys?: Keys[];
    }
  | { kind: 'example'; id: string }
  /** composition '' with on: a comment on another library item (kind:name). */
  | { kind: 'note'; composition: string; on?: string; id: string };
/** A tool the agent called; `at` is how much of the reply's text came before it, so a chat shows text and tools in
 * the order they happened. `result`: the versions a comparison link pinned, the only part of an answer a reply keeps
 * (agent/results.ts). */
export type ToolCall = { name: string; input?: unknown; ok?: boolean; at?: number; result?: { compare: ComparisonSource[] } };
/** Something the agent asks the person (agent/turn.ts): 2 to 4 options, one picked or (multiSelect) several. */
export type Question = { question: string; header?: string; options: { label: string; description?: string }[]; multiSelect?: boolean };
export type Message = {
  id: string;
  role: 'user' | 'agent';
  text: string;
  at: string;
  refs?: Ref[];
  quotes?: Quote[];
  skill?: string;
  engine?: string;
  model?: string;
  provider?: string;
  tools?: ToolCall[];
  /** What the model thought, each at the length of the text and the number of tools that came before it. */
  thinking?: { text: string; at: number; tools: number }[];
  /** Once done: tokens in and out, how long the reply took (ms), and what it cost in US dollars (`price`: at the
   * official prices, as the usage page estimates it). */
  usage?: { input?: number; output?: number; ms?: number; cost?: number; costSource?: 'reported' | 'price' };
  /** How much of the conversation the model read on the reply's latest request, and its window when the engine says. */
  context?: { tokens: number; window?: number };
  /** What the agent asked before doing something the person's settings do not allow by themselves; `allow` once answered.
   * With questions, what it asked the person before going on, and their answers (question → picks or their words). */
  asks?: { id: string; tool: string; title?: string; allow?: boolean; questions?: Question[]; answers?: Record<string, string> }[];
  status?: 'running' | 'done' | 'error';
  error?: string;
  /** The error was the model's service refusing for now (rate limited, quota used up): said plainly above the error. */
  limit?: ModelLimit & { provider: string; model: string; detail?: string };
  /** The error's reference in the log (Settings › Diagnostics, `moga logs <ref>`). */
  ref?: string;
  /** The version the project was at when this reply started. */
  checkpoint?: string;
  /** A message the person did not write: an orchestrator's instructions to its assignment, or its assignments' reports. */
  from?: 'orchestrator' | 'report';
  reports?: { chat: string; title: string; status: 'done' | 'error' }[];
  /** A message of the person's to an orchestrator: the assignments it handed it to (started, or sent it on to). */
  to?: { chat: string; title: string; how: 'started' | 'sent' }[];
  /** Sent while a turn ran: waiting to steer it (pending), read by it (steered), or waiting for its own turn (queued). */
  later?: 'pending' | 'steered' | 'queued';
  /** An error MOGA gave a code (core/error-code.ts), worded in the Studio's language: a request from another device
   * whose result was not written says why (ask/cancelled, ask/taken_over, …). */
  code?: string;
  /** A message sent to the chat's home device whose outcome nobody can confirm (live sync, sync.md#chats): its ask,
   * the changes that landed under it, and what the person may do (run it again, give it up). */
  unknown?: { ask: string; commits: { rev: number; commits?: { op: string; message: string }[] }[]; actions: ('confirm' | 'abandon')[] };
};
/** What fills a conversation's context (chat_context, agent/context-usage.ts). */
export type ContextSource =
  | 'system'
  | 'tools'
  | 'input'
  | 'skills'
  | 'quotes'
  | 'references'
  | 'composition'
  | 'summary'
  | 'replies'
  | 'thinking'
  | 'tool-calls';
export type ContextUsage = {
  engine: string;
  model?: string;
  used: number;
  window: number;
  windowFrom: 'engine' | 'model' | 'guess';
  measured: boolean;
  compactAt?: number;
  parts: { source: ContextSource; tokens: number; tools?: { name: string; calls: number; tokens: number }[] }[];
  /** What the conversation cost so far in US dollars: its own calls, and an orchestrator's assignments'. */
  cost?: {
    total: number;
    own: number;
    assignments: { count: number; cost: number };
    calls: number;
    unpriced: number;
    atPrice: boolean;
    subscription: boolean;
  };
};
/** An orchestrator reads the project and hands the work to assignments (agent/orchestrate.ts); an assignment names its
 * orchestrator (parent) and works in a mode (compose, edit; none is design). */
type ChatRole = { mode?: string; orchestrator?: boolean; parent?: string; brief?: string; owns?: string[]; resolved?: string };
export type Chat = ChatRole & { id: string; title: string; engine: EngineId; model?: string; provider?: string; composition?: string; messages: Message[] };
export type ChatSummary = ChatRole & {
  id: string;
  createdAt: string;
  title: string;
  engine: EngineId;
  count: number;
  last: string;
  status: 'running' | 'done' | 'error' | 'empty';
  preview: string;
  /** The questions its turn waits on the person for (asks of its last message, unanswered). */
  asking?: { id: string; tool: string; questions?: NonNullable<Message['asks']>[number]['questions'] }[];
};
export type EngineId = 'api' | 'claude' | 'codex' | 'deepseek';
export type Engine = { id: EngineId; label: string; ok: boolean; detail: string };
/** A model to answer with, picked in the composer: the engine's own (Claude Code's, Codex's) or a service's (api). */
export type Pick = { model?: string; provider?: string };
/** A model's service refusing it for now: too many requests, or its quota used up; `until` when to try again (ms). */
export type ModelLimit = { kind: 'rate' | 'quota'; until?: number };
export type AgentModel = { id: string; name?: string; isDefault?: boolean; limit?: ModelLimit };
/** Who serves a set of models (list_agent_models): Claude Code or Codex on its login (a subscription or a key), or a
 * model service on its key. */
export type ModelGroup = {
  engine: EngineId;
  provider?: string;
  label: string;
  ok: boolean;
  detail: string;
  billing?: 'subscription' | 'key';
  plan?: string;
  model?: string | null;
  /** The service the api engine answers with when a conversation names none. */
  active?: boolean;
  models: AgentModel[];
};
export type Skill = { name: string; description: string };

export type ChatStoreResults = {
  lint: Lint;
  list_agent_models: { groups: ModelGroup[] };
  list_engines: Engine[];
  list_skills: Skill[];
  list_chats: ChatSummary[];
  get_chat: Chat;
  new_chat: Chat;
  rename_chat: Chat;
  delete_chat: { removed: string };
  /** stopped: a turn here was stopped; on home: the chat's home device was asked to stop it. */
  stop_chat: { stopped: boolean; on?: 'home' };
};
