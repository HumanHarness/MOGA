// Which agent the person works with, and so what the Agent panel (the rail's conversation switch, agent-pane.tsx)
// shows: the built-in agent (对话, with 批注 a tab beside it) or an agent outside MOGA over MCP (批注 alone: such an
// agent cannot use the chat, only the feedback handed to it). Chosen on the first card of the conversation
// (agent-access.tsx), switched in the panel's header, kept on this computer (docs/decisions/studio.md#agent-panel).
import { signal, Storage } from 'nsh';
import { scoped } from '../scope';

export type AgentMode = 'builtin' | 'mcp';
/** Kept under the first card's key: a choice made there before is the mode now. */
const KEY = 'moga.chat-agent-choice';
/** Whether the person has chosen yet (the first card asks until then). */
export const modeChosen = signal(true);
export const agentMode = signal<AgentMode>('builtin');
void Storage.getItem(KEY)
  .then((v) => {
    modeChosen.set(!!v);
    if (v === 'mcp' || v === 'builtin') agentMode.set(v);
  })
  .catch(() => modeChosen.set(false));

export function setAgentMode(m: AgentMode) {
  agentMode.set(m);
  modeChosen.set(true);
  void Storage.setItem(KEY, m);
}
export const builtIn = () => agentMode() === 'builtin';

/** What the panel shows with the built-in agent: its conversation or the feedback; with an outside agent, always the
 * feedback. */
export const agentView = scoped<'chat' | 'feedback'>('chat');
export const shownView = () => (builtIn() ? agentView() : 'feedback');

/** Asked once on this computer, the first time an outside agent waits for feedback while the built-in agent is the
 * mode: switch to 批注? Never switched without asking. */
const ASKED = 'moga.mcp-switch-asked';
export const switchAsked = signal(true);
void Storage.getItem(ASKED)
  .then((v) => switchAsked.set(!!v))
  .catch(() => switchAsked.set(true));
export function answerSwitch(yes: boolean) {
  switchAsked.set(true);
  void Storage.setItem(ASKED, '1');
  if (yes) setAgentMode('mcp');
}
