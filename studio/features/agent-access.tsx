// A desktop project uses the running app's MCP server, including when the OS picked its port.
//
// Which agent a person works with on a project (docs/decisions/feedback.md#agent-mode): the built-in one, which
// takes feedback and a conversation, or one outside MOGA over MCP or the CLI, which takes feedback alone. It is the
// person's own way of working, so it is kept for them on this project, never in the project: two people on one cloud
// project can each use their own. The first choice on this device (KEY) stands for every project not chosen for yet.
import { platform, signal, Storage, Text, View } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { inApp, projectId, server, SERVED, WEB } from '../api';
import { onThisComputer } from '../../core/serve-info.ts';
import { info } from '../store';
import { account } from './account';
import { Button } from '../ui/button';
import { copy } from './copy';
import { guide, startGuide } from './guide';
import { hubView, type HubView } from './hub-view';
import { isOpen } from '../panels';

export type AgentMode = 'builtin' | 'mcp';
const KEY = 'moga.chat-agent-choice';
const MODES = 'moga.agent-mode';
const first = signal(false);
/** The first choice made on this device, the mode of every project not chosen for since. */
const device = signal<AgentMode | null>(null);
/** The choice per person and project (`account:project`). */
const modes = signal<Record<string, AgentMode>>({});
const isMode = (v: unknown): v is AgentMode => v === 'builtin' || v === 'mcp';
void Storage.getItem(KEY)
  .then((value) => {
    first.set(!value);
    if (isMode(value)) device.set(value);
  })
  .catch(() => first.set(true));
void Storage.getItem(MODES)
  .then((v) => {
    const all = v ? (JSON.parse(v) as Record<string, unknown>) : {};
    modes.set(Object.fromEntries(Object.entries(all).filter((e): e is [string, AgentMode] => isMode(e[1]))));
  })
  .catch(() => {
    /* a broken entry: the device's choice */
  });
const modeKey = () => `${account()?.id ?? 'local'}:${projectId() || info()?.id || ''}`;
/** The agent this person works with on this project; built-in until they choose another. */
export const agentMode = (): AgentMode => modes()[modeKey()] ?? device() ?? 'builtin';
/** Whether the person has not chosen yet on this device (the first run's question shows). */
export const choosing = () => first() && !!desktopMcpUrl();
/** Keeps `mode` as this person's agent on this project (and as the device's first choice, if it had none). */
export function setAgentMode(mode: AgentMode) {
  const next = { ...modes(), [modeKey()]: mode };
  modes.set(next);
  void Storage.setItem(MODES, JSON.stringify(next));
  if (first() || !device()) {
    first.set(false);
    device.set(mode);
    void Storage.setItem(KEY, mode);
  }
}

/** Asked once on this device, the first time an agent outside MOGA waits for feedback while the person works with the
 * built-in one: show 批注 alone? Never switched without asking (feedback-hub.tsx SwitchOffer). */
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

/** The side of 反馈 showing: 批注 alone for an agent outside MOGA; else the one last turned to, the conversation at first. */
export const hubShown = (): HubView => (agentMode() === 'mcp' ? 'feedback' : (hubView() ?? 'chat'));
/** 批注 shows in the panel now: a piece of feedback opens there, not over the frame. */
export const feedbackShowing = () => hubShown() === 'feedback' && isOpen('chat');

export function desktopMcpUrl() {
  if (!platform.desktop || WEB || SERVED || inApp() || !onThisComputer(server())) return '';
  const id = projectId() || info()?.id;
  return id ? `${server()}/p/${id}/mcp` : '';
}

export async function copyMcpPrompt() {
  const url = desktopMcpUrl();
  if (!url) return;
  const prompt = tr('agent_access.prompt', { url });
  if (await copy(prompt, 'MCP')) setAgentMode('mcp');
}

export function ChatAgentChoice() {
  return (
    <If when={choosing() && !guide()}>
      <View class="gap-(--space-2) px-(--space-3) py-(--space-2)">
        <Text class="text-(length:--type-title-small) text-foreground">{tr('agent_access.choice')}</Text>
        <Text class="text-(length:--type-body-small) text-muted-foreground">{tr('agent_access.external')}</Text>
        <Button
          testID="chat-choose-builtin"
          label={tr('agent_access.builtin')}
          variant="tonal"
          size="sm"
          onPress={() => {
            setAgentMode('builtin');
            startGuide('chat');
          }}
        />
        <Button testID="chat-choose-mcp" label={tr('agent_access.copy')} variant="outlined" size="sm" onPress={() => void copyMcpPrompt()} />
      </View>
    </If>
  );
}
