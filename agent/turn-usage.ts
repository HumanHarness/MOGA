// What one agent turn's model calls used, for the event log: each call as `agent.model_call` (its service, model,
// tokens by kind and cost), and the turn's totals for its `agent.turn_end`. Usage analytics (ops/analytics.ts) turns
// both into events; the usage ledger (ops/usage.ts) keeps the calls themselves.
import { log, type Scope } from '../core/log.ts';
import { costOfRecord, type Usage } from '../ops/usage.ts';

export function turnUsage(engine: string, scope: Scope) {
  const spent = { calls: 0, inputTokens: 0, outputTokens: 0, cacheRead: 0, cacheWrite: 0, provider: '', model: '' };
  return {
    /** One model call: logged, and added to the turn's totals. */
    call(u: Usage, billing?: string) {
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
          billing: billing ?? u.billing ?? 'key',
          input: u.input,
          output: u.output,
          cacheRead: u.cacheRead,
          cacheWrite: u.cacheWrite,
          reasoning: u.reasoning ?? 0,
          ...(paid.source !== 'none' ? { cost: paid.cost, costSource: paid.source } : {}),
        },
      });
    },
    /** The turn's engine, the last model it used and its totals, for its line in the log. */
    totals(model?: string) {
      return { engine, ...spent, model: spent.model || model || '' };
    },
  };
}
