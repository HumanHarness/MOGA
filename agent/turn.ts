// What one conversation turn takes and gives (DP8), shared by the engines and the loop they run API models with.
export type ToolCall = { name: string; input?: unknown; ok?: boolean };
/** Something the agent wants to do that the person's settings do not allow by themselves: a command, an edit. */
export type Ask = { id: string; tool: string; input?: unknown; title?: string };
export type TurnEvent =
  | { kind: 'text'; text: string }
  | { kind: 'tool'; call: ToolCall }
  | { kind: 'ask'; ask: Ask }
  | { kind: 'answered'; id: string; allow: boolean };
export type TurnInput = {
  system: string;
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
  /** Asks the person whether the agent may do this; resolves with their answer. Without it, the answer is no. */
  ask?: (a: Omit<Ask, 'id'>) => Promise<boolean>;
};
export type TurnResult = { text: string; session?: string; tools: ToolCall[]; model?: string };
