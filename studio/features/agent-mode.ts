// Which agent a person works with on a project (docs/decisions/feedback.md#agent-mode): the built-in one, which
// takes feedback and a conversation, or one outside MOGA over MCP or the CLI, which takes feedback alone. It is the
// person's own way of working, so it is kept for them on this project, never in the project: two people on one cloud
// project can each use their own. The first choice on this device (KEY) stands for every project not chosen for yet.
import { signal, Storage } from 'nsh';
import { projectId } from '../api';
import { info } from '../store';
import { account } from './account';
import { incoming } from './incoming';

export type AgentMode = 'builtin' | 'mcp';
const KEY = 'moga.chat-agent-choice';
const MODES = 'moga.agent-mode';
/** Nothing chosen on this device yet. */
export const firstRun = signal(false);
/** The first choice made on this device, the mode of every project not chosen for since. */
const device = signal<AgentMode | null>(null);
/** The choice per person and project (`account:project`). */
const modes = signal<Record<string, AgentMode>>({});
/** What holds while MOGA runs, over what was kept: the agent whose link opened the project here. A person who mostly
 * works with the built-in agent would otherwise get its chat from a link their other agent handed them. */
const now = signal<Record<string, AgentMode>>({});
const isMode = (v: unknown): v is AgentMode => v === 'builtin' || v === 'mcp';
void Storage.getItem(KEY)
  .then((value) => {
    firstRun.set(!value);
    if (isMode(value)) device.set(value);
  })
  .catch(() => firstRun.set(true));
void Storage.getItem(MODES)
  .then((v) => {
    const all = v ? (JSON.parse(v) as Record<string, unknown>) : {};
    modes.set(Object.fromEntries(Object.entries(all).filter((e): e is [string, AgentMode] => isMode(e[1]))));
  })
  .catch(() => {
    /* a broken entry: the device's choice */
  });
const modeKey = () => `${account()?.id ?? 'local'}:${projectId() || info()?.id || ''}`;
/** The agent this person works with on this project: the one that sent them here (a link an agent outside MOGA handed
 * them), until they choose another here; else the one they chose, and at first the built-in one. */
export const agentMode = (): AgentMode => now()[modeKey()] ?? (incoming.outside ? 'mcp' : (modes()[modeKey()] ?? device() ?? 'builtin'));
/** The project open now was opened from a link an agent outside MOGA handed over: it is that agent's, and nothing is kept. */
export const openedByAgent = () => now.set({ ...now(), [modeKey()]: 'mcp' });
/** Keeps `mode` as this person's agent on this project (and as the device's first choice, if it had none). */
export function setAgentMode(mode: AgentMode) {
  now.set({ ...now(), [modeKey()]: mode });
  const next = { ...modes(), [modeKey()]: mode };
  modes.set(next);
  void Storage.setItem(MODES, JSON.stringify(next));
  if (firstRun() || !device()) {
    firstRun.set(false);
    device.set(mode);
    void Storage.setItem(KEY, mode);
  }
}
