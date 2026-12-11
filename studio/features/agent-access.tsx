// A desktop project uses the running app's MCP server, including when the OS picked its port.
import { platform, signal, Storage, Text, View } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { inApp, projectId, server, SERVED, WEB } from '../api';
import { info } from '../store';
import { Button } from '../ui/button';
import { copy } from './copy';
import { guide, startGuide } from './guide';

const KEY = 'moga.chat-agent-choice';
const first = signal(false);
void Storage.getItem(KEY)
  .then((value) => first.set(!value))
  .catch(() => first.set(true));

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

function chosen(value: 'builtin' | 'mcp') {
  first.set(false);
  void Storage.setItem(KEY, value);
}

export function ChatAgentChoice() {
  return (
    <If when={first() && desktopMcpUrl() && !guide()}>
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
