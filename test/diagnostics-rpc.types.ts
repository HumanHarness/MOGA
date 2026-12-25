// Compile-only tests run by pnpm typecheck: the diagnostics batch's inputs and results (core/diagnostics-rpc.ts).
import { requestOperation } from '../studio/operation-client.ts';

type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;

// what Settings › Diagnostics reads stays what ops/ answers with
type LogStore = typeof import('../ops/log-store.ts');
const sameLogs: Same<import('../core/diagnostics-rpc.ts').DiagnosticsResults['logs'], ReturnType<LogStore['queryLog']>> = true;
const sameCounts: Same<Omit<import('../core/diagnostics-rpc.ts').LogCounts, 'conversations'>, ReturnType<LogStore['logBundle']>['counts']> = true;
void [sameLogs, sameCounts];

async function diagnostics(base: string) {
  // @ts-expect-error a reference is a string
  void requestOperation(base, 'logs', { ref: 1234 });
  // @ts-expect-error a level is one of four
  void requestOperation(base, 'export_logs', { level: 'loud' });
  // @ts-expect-error inline is a boolean
  void requestOperation(base, 'export_feedback', { inline: 'yes' });
  // @ts-expect-error fix is a boolean
  void requestOperation(base, 'doctor', { fix: 'yes' });
  const logs = await (await requestOperation(base, 'logs', { level: 'error' })).json();
  if (logs.ok) logs.result.entries.map((e) => e.ref?.trim());
  const packed = await (await requestOperation(base, 'export_logs', { inline: true })).json();
  if (packed.ok) void packed.result.counts.entries.toFixed();
  const doctor = await (await requestOperation(base, 'doctor', {})).json();
  if (doctor.ok) doctor.result.checks.map((c) => c.id satisfies 'node' | 'chromium' | 'engine' | 'ffmpeg');
  // @ts-expect-error doctor answers its checks, not a list of needs
  if (doctor.ok) void doctor.result.needs;
}
void diagnostics;
