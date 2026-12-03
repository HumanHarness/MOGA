// What one agent turn's model calls used: each call goes to the usage ledger (ops/usage.ts) and to the event log as
// `agent.model_call` (its service, model, tokens by kind and cost), and the turn's totals go on its `agent.turn_end`.
// Usage analytics (ops/analytics.ts) turns both into events.
import { log, type Scope } from '../core/log.ts';
import { addToReply, costOfRecord, recordUsage, type ReplyUsage, type Usage, type UsageRecord } from '../ops/usage.ts';

export function turnUsage(engine: string, scope: Scope & { chat: string }, project: string) {
  const spent = { calls: 0, inputTokens: 0, outputTokens: 0, cacheRead: 0, cacheWrite: 0, provider: '', model: '' };
  return {
    /** How much the model read on the turn's latest request: how big the conversation has grown. */
    read: 0,
    /** One model call: kept in the ledger, logged, and added to the turn's totals and to the reply's (returned). */
    call(reply: ReplyUsage | undefined, u: Usage, billing: UsageRecord['billing']): ReplyUsage {
      this.read = u.input + u.cacheRead + u.cacheWrite;
      recordUsage({ ...u, engine, purpose: 'chat', billing, project, chat: scope.chat });
      spent.calls++;
      spent.inputTokens += u.input;
      spent.outputTokens += u.output;
      spent.cacheRead += u.cacheRead;
      spent.cacheWrite += u.cacheWrite;
      spent.provider = u.provider;
      spent.model = u.model;
      const paid = costOfRecord(u);
      log('info', 'agent.model_call', {
        ...scope,
        data: {
          engine,
          provider: u.provider,
          model: u.model,
          billing,
          input: u.input,
          output: u.output,
          cacheRead: u.cacheRead,
          cacheWrite: u.cacheWrite,
          reasoning: u.reasoning ?? 0,
          ...(paid.source !== 'none' ? { cost: paid.cost, costSource: paid.source } : {}),
        },
      });
      return addToReply(reply, u);
    },
    /** The turn's engine, the last model it used and its totals, for its line in the log. */
    totals(model?: string) {
      return { engine, ...spent, model: spent.model || model || '' };
    },
  };
}
