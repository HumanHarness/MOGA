// What one conversation turn takes and gives (DP8), shared by the engines and the loop they run API models with.
export type ToolCall = { name: string; input?: unknown; ok?: boolean };
export type TurnEvent = { kind: 'text'; text: string } | { kind: 'tool'; call: ToolCall };
export type TurnInput = {
  system: string;
  prompt: string;
  session?: string;
  conversation: string;
  turn?: string;
  projectDir: string;
  repo: string;
  signal?: AbortSignal;
};
export type TurnResult = { text: string; session?: string; tools: ToolCall[]; model?: string };
