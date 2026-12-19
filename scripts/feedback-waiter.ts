// An agent outside MOGA waiting for a person's feedback on a project, as an MCP client in wait_feedback does: for the
// Studio's tests of who listens (studio/test/feedback-reword.test.tsx). Waits again after each return until stopped.
//   node scripts/feedback-waiter.ts <project> [client name]
import { createContext } from '../ops/context.ts';
import { registry } from '../ops/registry.ts';

const dir = process.argv[2];
if (!dir) throw new Error('usage: node scripts/feedback-waiter.ts <project> [client name]');
const ctx = createContext(dir);
ctx.surface = 'mcp';
ctx.client = process.argv[3] ?? 'Claude Code';
await registry.run('inbox', { all: true }, ctx);
for (;;) await registry.run('wait_feedback', { seconds: 600 }, ctx);
