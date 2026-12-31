// A desktop project uses the running app's MCP server, including when the OS picked its port.
import { platform, signal, Storage, Text, View } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { inApp, projectId, server, SERVED, WEB } from '../api';
import { onThisComputer } from '../../core/serve-info.ts';
import { info } from '../store';
import { agentMode, firstRun, setAgentMode } from './agent-mode';
import { Button } from '../ui/button';
import { copy } from './copy';
import { guide, startGuide } from './guide';
import { hubView, type HubView } from './hub-view';
import { isOpen } from '../panels';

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

/** Whether the person has not chosen yet on this device (the first run's question shows). */
export const choosing = () => firstRun() && !!desktopMcpUrl();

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
