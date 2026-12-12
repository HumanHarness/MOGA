// Compile-only tests run by pnpm typecheck: the settings and privacy batch's inputs and results (core/settings-rpc.ts).
import { requestOperation } from '../studio/operation-client.ts';

type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;

// what Settings and the start screen read stay what ops/ and agent/ answer
const sameEvents: Same<import('../core/settings-rpc.ts').TrackedEvent, import('../ops/analytics.ts').EventName> = true;
const sameActivity: Same<import('../core/settings-rpc.ts').ActivityReport, import('../ops/activity.ts').ActivityReport> = true;
const sameOrchestration: Same<import('../core/settings-rpc.ts').Orchestration, import('../agent/orchestrate.ts').Orchestration> = true;
void [sameEvents, sameActivity, sameOrchestration];

async function settings(base: string) {
  // @ts-expect-error the cap is in GiB, a number
  void requestOperation(base, 'set_memory', { gib: '4' });
  // @ts-expect-error assignments think off, low, medium or high
  void requestOperation(base, 'set_orchestration', { thinking: 'max' });
  // @ts-expect-error an answer is yes or no
  void requestOperation(base, 'set_analytics', { enabled: 'yes' });
  // @ts-expect-error an event is one ops/analytics.ts lists
  void requestOperation(base, 'track', { event: 'clicked' });
  // @ts-expect-error a stretch says how long it was
  void requestOperation(base, 'record_activity', { project: 'Sea' });
  const memory = await (await requestOperation(base, 'memory', {})).json();
  if (memory.ok) void memory.result.available?.toFixed();
  const status = await (await requestOperation(base, 'set_feedback_text', { enabled: true, screenshot: true })).json();
  if (status.ok) void (status.result.enabled satisfies boolean | null);
  const card = await (await requestOperation(base, 'activity', { weeks: 4 })).json();
  if (card.ok) card.result.days.map((d) => d.tokens.toFixed());
  const kept = await (await requestOperation(base, 'orchestration', {})).json();
  if (kept.ok) void kept.result.assignments?.thinking;
}
void settings;
