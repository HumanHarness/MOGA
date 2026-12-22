// A chat turn as it is made, through the AI SDK's headless chat (AbstractChat from `ai`, the same core its React and
// Vue bindings wrap) over NSH signals. chat_send with stream answers in the AI SDK's UI message protocol; each update
// of the agent's message arrives here as parts (text, and a dynamic tool part per MOGA operation it ran).
import { AbstractChat, DefaultChatTransport, type ChatState, type ChatStatus, type UIMessage } from 'ai';
import { base, unconfirmed, type Message, type Quote, type Ref } from './api';

class SignalState implements ChatState<UIMessage> {
  messages: UIMessage[] = [];
  status: ChatStatus = 'ready';
  error: Error | undefined = undefined;
  private onReply: (m: UIMessage) => void;
  constructor(onReply: (m: UIMessage) => void) {
    this.onReply = onReply;
  }
  pushMessage = (m: UIMessage) => {
    this.messages = [...this.messages, m];
    if (m.role === 'assistant') this.onReply(m);
  };
  popMessage = () => {
    this.messages = this.messages.slice(0, -1);
  };
  replaceMessage = (i: number, m: UIMessage) => {
    this.messages = this.messages.map((x, k) => (k === i ? m : x));
    if (m.role === 'assistant') this.onReply(m);
  };
  // the runtime has no structuredClone everywhere; parts are plain JSON
  snapshot = <T>(t: T): T => JSON.parse(JSON.stringify(t)) as T;
}
class TurnChat extends AbstractChat<UIMessage> {}

type Streamed = Pick<Message, 'text' | 'tools' | 'thinking' | 'asks'>;

/** The agent's message in MOGA's shape, from the parts streamed so far: each tool call and thought keeps its place in
 * the text. */
export function fromParts(m: UIMessage): Streamed {
  const text: string[] = [];
  const tools: NonNullable<Message['tools']> = [];
  const thinking: NonNullable<Message['thinking']> = [];
  const asks: NonNullable<Message['asks']> = [];
  // the length of the text the parts so far join into (below)
  const at = () => text.reduce((n, x, k) => n + x.length + (k ? 2 : 0), 0);
  for (const p of m.parts) {
    if (p.type === 'text') text.push(p.text);
    else if (p.type === 'reasoning') thinking.push({ text: p.text, at: at(), tools: tools.length });
    else if (p.type === 'data-ask') asks.push(p.data as NonNullable<Message['asks']>[number]);
    else if (p.type === 'dynamic-tool')
      tools.push({
        name: p.toolName,
        input: p.input,
        at: at(),
        ...(p.state === 'output-error' ? { ok: false } : p.state === 'output-available' ? { ok: true } : {}),
      });
  }
  return { text: text.join('\n\n'), tools, thinking, asks };
}

/** How long the stream may say nothing (the server says it is alive every 15 s) before the App stops waiting on it
 * and reads the saved conversation instead. */
const SILENT_MS = 45_000;

/** Sends one message and streams the reply: onReply gets the agent's message each time it grows. A stream that goes
 * silent is dropped (`dropped`); the caller reads the turn from the server then. */
export async function streamTurn(
  input: { chat: string; text: string; engine?: string; skill?: string; quotes?: Quote[]; refs?: Ref[] },
  onReply: (m: Streamed) => void,
): Promise<{ error?: string; dropped?: boolean }> {
  const at = base();
  const started = Date.now();
  let seen = started;
  let dropped = false;
  const turn: TurnChat = new TurnChat({
    id: input.chat,
    state: new SignalState((m) => {
      seen = Date.now();
      onReply(fromParts(m));
    }),
    onData: (part) => {
      seen = Date.now();
      const data = part.data;
      if (part.type === 'data-unconfirmed' && data && typeof data === 'object' && 'applied' in data && data.applied === true)
        unconfirmed(at, 'chat_send', seen - started);
    },
    transport: new DefaultChatTransport({
      api: `${at}/api/ops/chat_send`,
      // the operation's own input, not the SDK's default body: the server keeps the conversation
      prepareSendMessagesRequest: () => ({ body: { ...input, stream: true } }),
    }),
  });
  const watch = setInterval(() => {
    if (Date.now() - seen < SILENT_MS) return;
    dropped = true;
    void turn.stop();
  }, 5000);
  try {
    await turn.sendMessage({ text: input.text });
  } finally {
    clearInterval(watch);
  }
  if (dropped) return { dropped };
  return turn.error ? { error: turn.error.message } : {};
}
