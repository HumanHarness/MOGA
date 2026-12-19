// The Agent panel: one switch on the rail for working with an agent, the built-in one or one outside MOGA over MCP
// (docs/decisions/studio.md#agent-panel). With the built-in agent it is the conversation, and the feedback beside it,
// switched in its header (对话 | 批注 n); with an outside agent it is the feedback alone, since such an agent never uses the chat and reads
// only what is handed to it. Its rail switch and header take the mode's icon and name (对话, a sparkle in a bubble;
// 批注, a pin on a frame); the header's agent menu switches the mode (a sparkle for the built-in agent, a plug for MCP).
import { Text, View } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { Button } from '../ui/button';
import { Icon } from '../ui/icon';
import { Picker } from '../ui/select';
import { Segmented } from '../ui/tabs';
import { agentMode, agentView, answerSwitch, builtIn, setAgentMode, shownView, switchAsked, type AgentMode } from './agent-mode';
import { ChatPane } from './chat';
import { FeedbackPane, openCount } from './feedback-panel';
import { FollowToggle } from './follow';
import { waiter, waiting } from './hand-feedback';

/** The panel's name and icon on the rail and in its header: what it shows in this mode. */
export const agentTitle = () => tr(builtIn() ? 'panel.chat' : 'panel.feedback');
export const agentIcon = () => (builtIn() ? ('chat-spark' as const) : ('feedback-pin' as const));

/** The header's end: with the built-in agent the switch between the conversation and the feedback, the agent menu, then (on the conversation) following the agent's work. */
export function AgentActions() {
  return (
    <View class="flex-row items-center gap-(--space-1)">
      <If when={builtIn()}>
        <Segmented
          value={agentView()}
          items={[
            { value: 'chat', label: tr('panel.chat') },
            { value: 'feedback', label: openCount() ? tr('agent_panel.feedback_n', { n: openCount() }) : tr('panel.feedback') },
          ]}
          onChange={(v) => agentView.set(v)}
          testID="agent-view"
        />
      </If>
      <Picker
        icon={builtIn() ? 'agent-spark' : 'plug'}
        label={tr('agent_panel.mode')}
        value={agentMode()}
        align="end"
        items={[
          { value: 'builtin', title: tr('agent_panel.builtin'), icon: 'agent-spark' },
          { value: 'mcp', title: tr('agent_panel.mcp'), icon: 'plug' },
        ]}
        onChange={(v) => setAgentMode(v as AgentMode)}
        wide
        testID="agent-mode"
      />
      <If when={shownView() === 'chat'}>
        <FollowToggle />
      </If>
    </View>
  );
}

/** The first time an outside agent waits for feedback while the built-in agent is the mode: switch to 批注? Once. */
function SwitchOffer() {
  return (
    <If when={builtIn() && waiting() && !switchAsked()}>
      <View class="mx-(--space-3) mt-(--space-2) gap-(--space-2) rounded-(--radius-lg) bg-secondary-container p-(--space-3)" testID="agent-switch-offer">
        <View class="flex-row items-center gap-(--space-2)">
          <Icon name="plug" size={16} tone="on-secondary-container" />
          <Text class="min-w-0 flex-1 text-(length:--type-body-medium) leading-(--type-body-medium-line) text-on-secondary-container">
            {tr('agent_panel.offer', { who: waiter() })}
          </Text>
        </View>
        <View class="flex-row justify-end gap-(--space-2)">
          <Button label={tr('agent_panel.offer_no')} variant="text" size="sm" onPress={() => answerSwitch(false)} testID="agent-switch-no" />
          <Button
            label={tr('agent_panel.offer_yes')}
            icon="feedback-pin"
            variant="tonal"
            size="sm"
            onPress={() => answerSwitch(true)}
            testID="agent-switch-yes"
          />
        </View>
      </View>
    </If>
  );
}

export function AgentPane() {
  return (
    <View class="flex-1" testID="agent-pane">
      <SwitchOffer />
      <If when={shownView() === 'chat'} else={<FeedbackPane />}>
        <ChatPane />
      </If>
    </View>
  );
}
