// A desktop project uses the running app's MCP server, including when the OS picked its port.
import { platform, Text, View } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { inApp, projectId, server, SERVED, WEB } from '../api';
import { info } from '../store';
import { Button } from '../ui/button';
import { copy } from './copy';
import { guide, startGuide } from './guide';

import { modeChosen, setAgentMode } from './agent-mode';

export function desktopMcpUrl() {
  if (!platform.desktop || WEB || SERVED || inApp() || !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(server())) return '';
  const id = projectId() || info()?.id;
  return id ? `${server()}/p/${id}/mcp` : '';
}

export async function copyMcpPrompt() {
  const url = desktopMcpUrl();
  if (!url) return;
  const prompt = tr('agent_access.prompt', { url });
  if (await copy(prompt, 'MCP')) chosen('mcp');
}

/** The first card's choice is the Agent panel's mode (agent-mode.ts): copying the prompt switches it to 批注. */
const chosen = setAgentMode;

export function ChatAgentChoice() {
  return (
    <If when={!modeChosen() && desktopMcpUrl() && !guide()}>
      <View class="gap-(--space-2) px-(--space-3) py-(--space-2)">
        <Text class="text-(length:--type-title-small) text-foreground">{tr('agent_access.choice')}</Text>
        <Text class="text-(length:--type-body-small) text-muted-foreground">{tr('agent_access.external')}</Text>
        <Button
          testID="chat-choose-builtin"
          label={tr('agent_access.builtin')}
          variant="tonal"
          size="sm"
          onPress={() => {
            chosen('builtin');
            startGuide('chat');
          }}
        />
        <Button testID="chat-choose-mcp" label={tr('agent_access.copy')} variant="outlined" size="sm" onPress={() => void copyMcpPrompt()} />
      </View>
    </If>
  );
}
