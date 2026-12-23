// What one conversation turn takes and gives (DP8), shared by the engines and the loop they run API models with.
import type { Usage } from '../ops/usage.ts';
import type { ChatMode } from './modes.ts';
import type { ComparisonSource } from '../core/history.ts';

/** A tool as a source lists it, and the source: the MCP server, the file tools, an orchestrator's own (api-chat.ts). */
export type Tool = { name: string; description?: string; inputSchema: unknown };
/** A picture a tool answered with (look): base64 data and its type. */
export type Image = { mimeType: string; data: string };
export type Tools = {
  list(): Promise<Tool[]>;
  call(name: string, input: unknown): Promise<{ ok: boolean; text: string; images?: Image[] }>;
  close(): void;
};
/** A tool the agent called; `at` is how much of the reply's text came before it, so a chat shows text and tools in
 * the order they happened. */
export type ToolCall = { name: string; input?: unknown; ok?: boolean; at?: number; result?: KeptResult };
/** What of a call's answer the conversation keeps (results.ts keptResult): only what the Studio replays from it, the
 * versions a comparison link pinned (a link that left them to the server names none in its input). */
export type KeptResult = { compare: ComparisonSource[] };
/** Something the agent wants to do that the person's settings do not allow by themselves: a command, an edit; or, with
 * questions, what it asks the person before it goes on (a request of one sentence leaves the film's length, look or
 * voice open), each answered by picking options or in their own words. */
export type Ask = { id: string; tool: string; input?: unknown; title?: string; questions?: Question[] };
/** One thing the agent asks, as Claude Code's AskUserQuestion asks it: 2 to 4 options, one picked or (multiSelect)
 * several; the person may also answer in their own words. header: a short tag for it ("Length", "Look"). */
export type Question = { question: string; header?: string; options: { label: string; description?: string }[]; multiSelect?: boolean };
/** What the person answered: each question's text → the labels they picked (comma-separated) or what they wrote. */
export type Answers = Record<string, string>;
export type TurnEvent =
  | { kind: 'text'; text: string }
  /** What the model thought before it answered or called a tool, where the engine shows it. */
  | { kind: 'thinking'; text: string }
  | { kind: 'tool'; call: ToolCall }
  | { kind: 'ask'; ask: Ask }
  | { kind: 'answered'; id: string; allow: boolean; answers?: Answers }
  /** What one model call used, as soon as it is known (a turn stopped half-way has still spent it). */
  | { kind: 'usage'; usage: Usage; billing: 'key' | 'subscription' }
  /** How much the model read on its latest request (every token of the conversation it was sent), and how much it can
   * read at most when the engine says (Claude Code's and Codex's do): the conversation's context, as the ring shows it. */
  | { kind: 'context'; tokens: number; window?: number };
/** An API conversation as the model last read it (DP8): every message so far (the system prompt first, then each
 * turn's request, tool calls and answers) and the tools sent with them. A turn appends to it and sends it whole, so
 * the provider's prefix cache covers everything before the new message; it changes only when it is compacted. */
export type Transcript = { messages: unknown[]; tools: string[] };
/** How much the model thinks before it answers: off, or an effort; none is the model's own default. */
export type Thinking = 'off' | 'low' | 'medium' | 'high';
export type TurnInput = {
  system: string;
  thinking?: Thinking;
  /** A restricted conversation (modes.ts): the api engines send only its few tools. */
  mode?: ChatMode | 'orchestrate';
  /** Tools of this process the turn also gets (an orchestrator's assignment tools). */
  tools?: Tools;
  /** The api engines: the conversation to go on from (none: start one). */
  transcript?: Transcript;
  prompt: string;
  session?: string;
  conversation: string;
  turn?: string;
  projectDir: string;
  /** Folders beyond the project the agent may read without asking: the product codebases linked to it. */
  dirs?: string[];
  repo: string;
  signal?: AbortSignal;
  /** The model to answer with (an id from models()); the engine's default without it. */
  model?: string;
  /** The api engine: the model service to answer with (one with a key); the one Settings made active without it. */
  provider?: string;
  /** Asks the person these questions; resolves with their answers (none for a question they skipped, all none when the
   * turn was stopped). Without it, the agent cannot ask and decides for itself. */
  question?: (qs: Question[]) => Promise<Answers>;
  /** What the person sent while the turn runs (steer): taken before the next step, so the turn goes on with it. An
   * engine without it leaves those messages to a turn of their own once this one ends. */
  steer?: () => string | undefined;
  /** Runs a write of the agent's file tools as one change in the project's history: under its lock, attributed to this
   * turn, with what the write says it answers and follows. Without it, a write only waits for the lock and the turn's
   * end records what it changed (history.settle). */
  record?: <T>(c: FileChange, write: () => T) => Promise<T>;
  /** Asked before each tool the agent calls: null when it may run, else why not (the turn then stops). A turn that runs
   * a chat ask from another device asks its room that the ask's lease holds and its sender may still edit
   * (sync.md#chats); any other turn has none. */
  gate?: Gate;
  /** The agent's own file tool wrote this file (as the tool named it): recorded as this turn's. */
  wrote?: (path: string) => Promise<void>;
  /** Root compositions affected by a file, including imports and rule edits. */
  affected?: (file: string) => string[];
  /** The compile errors of a TSX composition a file tool just wrote, as lines to act on; '' when it compiles or the
   * path is no composition (WriteChecks.compiled). */
  compiled?: (path: string, before?: string) => Promise<string>;
};
/** Whether a tool may run now: null, or why not in words for the agent. */
export type Gate = (tool: string) => Promise<string | null>;

/** What a conversation's file writes ask of MOGA's compiler and its refs, which conversations do not import (the
 * registry and the renderer depend on them, not they on those: design/axioms.json); given by whoever opens the
 * conversations (ops/context.ts, web/src/moga.ts). */
export type WriteChecks = {
  affected?: (projectDir: string, file: string) => string[];
  /** The compile errors of the TSX composition at `path`, as lines to act on; '' when it compiles or is none. */
  compiled(projectDir: string, path: string, before?: string): Promise<string>;
  /** Throws when a feedback id or a basis ref names nothing; turns the basis into full refs. */
  refs(w: FileChange): void;
};
/** What a file write says about itself, as MOGA's own operations do: why, the feedback it answers and what it follows. */
export type FileChange = { path: string; message?: string; feedback?: string[]; basis?: string[] };
export type TurnResult = { text: string; session?: string; tools: ToolCall[]; model?: string; transcript?: Transcript };
