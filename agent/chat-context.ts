// A conversation's context and cost (chat_context): what fills its context, from the api conversation as the model
// last read it or else from what MOGA sent the engine and what came back (context-usage.ts tallies them), and what it
// cost so far from the usage ledger, an orchestrator's assignments included.
import { APPEND_ONLY, COMPACT_AT, type Chats, type Target } from './chat.ts';
import { contextUsage, tallyMessages, tallyTranscript, type ContextUsage, type SessionCost } from './context-usage.ts';
import { DEEPSEEK } from './engines.ts';
import { modeOf, type ChatMode } from './modes.ts';
import { chatCost } from '../ops/usage.ts';

/** How full a conversation's context is and what fills it; the total is the engine's own count of the latest request
 * when there is one. Without a chat, what a new one would start with. `tools` estimates the functions an api
 * conversation sends (the ones it loaded so far, or the first turn's). */
export function chatContext(chats: Chats, id: string | undefined, tools: (sent?: string[], mode?: ChatMode) => number, to?: Target): ContextUsage {
  const c = id ? chats.get(id) : undefined;
  const engine = c?.engine ?? to?.engine ?? 'deepseek';
  const api = APPEND_ONLY.has(engine);
  const replies = (c?.messages ?? []).filter((m) => m.role === 'agent');
  const last = [...replies].reverse().find((m) => m.context?.tokens);
  const model = c?.model ?? to?.model ?? replies.at(-1)?.model ?? (engine === 'deepseek' ? DEEPSEEK.model : engine === 'api' ? undefined : engine);
  const x = c && api ? chats.context(c.id) : undefined;
  const mode = modeOf(c?.mode ?? to?.mode);
  const tally = x
    ? tallyTranscript(x.transcript.messages, tools(x.transcript.tools, mode))
    : tallyMessages(
        chats.system(c),
        (c?.messages ?? [])
          .filter((m) => m.status !== 'error')
          .map((m) => {
            if (m.role === 'agent') return { role: 'agent' as const, prompt: m.text, thinking: m.thinking?.map((t) => t.text), tools: m.tools };
            let prompt = m.text;
            try {
              prompt = chats.compose(c!, m);
            } catch {
              // a skill gone since: the words alone
            }
            return { role: 'user' as const, prompt };
          }),
      );
  if (!x && api) tally.add('tools', tools(undefined, mode));
  const usage = contextUsage({
    engine,
    ...(model ? { model } : {}),
    tally,
    // the latest count the engine gave: a reply that failed or is still running leaves it as it was
    ...(last?.context?.tokens ? { measured: last.context.tokens } : {}),
    ...(last?.context?.window ? { window: last.context.window } : {}),
    ...(api ? { compactAt: COMPACT_AT } : {}),
  });
  return c ? { ...usage, cost: sessionCost(chats, c.id) } : usage;
}

/** What a conversation cost so far, from the usage ledger, with the assignments an orchestrator started (the chats
 * whose parent it is). */
export function sessionCost(chats: Chats, id: string): SessionCost {
  const kids = chats
    .list()
    .filter((x) => (x as { parent?: string }).parent === id)
    .map((x) => x.id);
  const by = chatCost([id, ...kids], chats.project.name);
  const all = Object.values(by);
  const own = by[id]!.cost;
  const theirs = kids.reduce((n, k) => n + by[k]!.cost, 0);
  return {
    total: own + theirs,
    own,
    assignments: { count: kids.length, cost: theirs },
    calls: all.reduce((n, t) => n + t.calls, 0),
    unpriced: all.reduce((n, t) => n + t.unpriced, 0),
    atPrice: all.some((t) => t.atPrice),
    subscription: all.some((t) => t.subscription),
  };
}
