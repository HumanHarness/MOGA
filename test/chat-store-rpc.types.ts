// Compile-only tests run by pnpm typecheck: the chat store batch's inputs and results (core/chat-rpc.ts). The registry's
// rpcOperation already checks that what ops/ and agent/ answer fits the Studio's view of a conversation.
import { requestOperation } from '../studio/operation-client.ts';

async function chatStore(base: string) {
  // @ts-expect-error a conversation runs on one of four engines
  void requestOperation(base, 'new_chat', { engine: 'gpt' });
  // @ts-expect-error a conversation is a draft to compose, edit or orchestrate
  void requestOperation(base, 'new_chat', { engine: 'deepseek', mode: 'design' });
  // @ts-expect-error get_chat names its conversation
  void requestOperation(base, 'get_chat', {});
  // @ts-expect-error a new title is text
  void requestOperation(base, 'rename_chat', { id: 'c1', title: 3 });
  // @ts-expect-error list_agent_models filters to a login's engine or api
  void requestOperation(base, 'list_agent_models', { engine: 'deepseek' });
  // @ts-expect-error render is a boolean
  void requestOperation(base, 'lint', { composition: 'main', render: 'no' });
  const made = await (await requestOperation(base, 'new_chat', { engine: 'api', provider: 'deepseek', mode: 'orchestrate' })).json();
  if (made.ok) made.result.messages.map((m) => m.role satisfies 'user' | 'agent');
  const listed = await (await requestOperation(base, 'list_chats', {})).json();
  if (listed.ok) listed.result.map((c) => c.status satisfies 'running' | 'done' | 'error' | 'empty');
  const stopped = await (await requestOperation(base, 'stop_chat', { id: 'c1' })).json();
  if (stopped.ok) void (stopped.result.stopped satisfies boolean);
  const gone = await (await requestOperation(base, 'delete_chat', { id: 'c1' })).json();
  if (gone.ok) void gone.result.removed.trim();
  const models = await (await requestOperation(base, 'list_agent_models', { engine: 'api' })).json();
  if (models.ok) models.result.groups.map((g) => g.models.map((m) => m.limit?.kind));
  const engines = await (await requestOperation(base, 'list_engines', {})).json();
  if (engines.ok) engines.result.map((e) => e.id satisfies 'api' | 'claude' | 'codex' | 'deepseek');
  const lint = await (await requestOperation(base, 'lint', { composition: 'main', render: false })).json();
  if (lint.ok) lint.result.issues.map((x) => x.severity satisfies 'error' | 'warn' | 'review');
  // @ts-expect-error an issue names its element, not its layer
  if (lint.ok) lint.result.issues.map((x) => x.layer.trim());
  const skills = await (await requestOperation(base, 'list_skills', {})).json();
  // @ts-expect-error a skill is listed without its body
  if (skills.ok) skills.result.map((s) => s.body.trim());
}
void chatStore;
