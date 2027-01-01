import type { Ref } from '../core/chat-ref.ts';
import type { InPage } from '../core/page-parts.ts';
import type { Keys } from '../ops/feedback.ts';
import type { EngineId, ToolCall } from './engines.ts';
import type { Later } from './held.ts';
import type { Failure } from './limits.ts';
import type { Answers, Question } from './turn.ts';

export type Region = { x: number; y: number; w: number; h: number };
/** Something the person quoted: an earlier message, a moment of the video (optionally a circled region), or an example. */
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
  | { kind: 'note'; composition: string; on?: string /* a library item's comment: composition '' */; id: string };
/** Where an orchestrator passed a message of the person's: an assignment it started for it, or one it sent it on to. */
export type Routed = { chat: string; title: string; how: 'started' | 'sent' };
/** A question or permission a turn waits on the person for. */
export type Asking = Omit<NonNullable<Message['asks']>[number], 'answers'>;
export type Message = Failure & {
  id: string;
  role: 'user' | 'agent';
  text: string;
  at: string;
  refs?: Ref[];
  quotes?: Quote[];
  skill?: string;
  engine?: EngineId;
  model?: string;
  /** The api engine's model service that answered (OpenRouter, OpenCode Go …). */
  provider?: string;
  tools?: ToolCall[];
  /** What the model thought, each at the length of the text and the number of tools that came before it. */
  thinking?: { text: string; at: number; tools: number }[];
  /** Once done: tokens in and out, how long the reply took (ms), and what it cost in US dollars (`costSource`: what the
   * service reported, else at the models' official prices; none when a call had no price). */
  usage?: { input?: number; output?: number; ms?: number; cost?: number; costSource?: 'reported' | 'price' };
  /** What the model read on the reply's latest request, and its window when the engine says (chat_context). */
  context?: { tokens: number; window?: number };
  /** What the agent asked the person before doing something their settings do not allow by themselves; `allow` once answered. */
  asks?: { id: string; tool: string; title?: string; allow?: boolean; questions?: Question[]; answers?: Answers }[];
  status?: 'running' | 'done' | 'error';
  error?: string;
  /** The error's reference in the log (logs <ref>), shown beside it. */
  ref?: string;
  /** The version the project was at when this reply started: going back to before the reply restores it. */
  checkpoint?: string;
  /** Who sent a user message that the person did not write: an orchestrator (to its assignment), or the reports of
   * its assignments (to the orchestrator). */
  from?: 'orchestrator' | 'report';
  /** A message of the person's to an orchestrator: the assignments it was handed to (started, or sent on). */
  to?: Routed[];
  /** A report message: the assignments it reports on. */
  reports?: { chat: string; title: string; status: 'done' | 'error' }[];
  /** An assignment's reply its orchestrator has had as a report. */
  reported?: boolean;
  /** What the person said to an assignment directly, once its orchestrator has been told on its next turn. */
  relayed?: boolean;
  /** A report answered without a turn (assignments.ts): the orchestrator reads it on its next one. */
  quick?: boolean;
  /** Sent while a turn ran (held.ts): waiting to steer it (pending), read by it (steered), or waiting for its own turn (queued). */
  later?: Later;
  /** It waited while a turn ran and then had a turn of its own: written before the reply above it was finished. */
  early?: true;
};
