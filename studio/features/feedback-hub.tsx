// 反馈, one panel and one switch on the rail for everything a person tells the agent (docs/decisions/feedback.md
// #feedback-panel): 批注, feedback pinned to what it is about, and 对话, the conversation with the built-in agent.
// Both are the same job, so they share a place instead of taking two. The header holds the two sides as icons (their
// names in tooltips) and the agent the person works with (agent-access.tsx): a person working with an agent outside
// MOGA has no conversation here, so 批注 is all the panel shows.
//
// The panel keeps the conversation's id (`chat`): layouts, the rail's order and what a person took off the rail are
// kept by it, and the retired 批注 panel's place goes to it (panels.tsx restore).
import { View } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { onScope } from '../scope';
import { registerPanel } from '../panels';
import { IconButton } from '../ui/button';
import { Picker } from '../ui/select';
import { ChatPane } from './chat';
import { FollowToggle } from './follow';
import { FeedbackPane, waitingCount } from './feedback-panel';
import { agentMode, ChatAgentChoice, hubShown, setAgentMode, type AgentMode } from './agent-access';
import { hubView, type HubView } from './hub-view';

/** The two sides as icons, their names in tooltips; one side alone has no switch. */
function Sides() {
  const side = (v: HubView, icon: 'message-square-text' | 'message-square', label: string) => (
    <IconButton icon={icon} size="sm" selected={hubShown() === v} label={label} onPress={() => hubView.set(v)} testID={`hub-${v}`} />
  );
  return (
    <If when={agentMode() === 'builtin'}>
      <View class="flex-row items-center gap-(--space-1)">
        {side('feedback', 'message-square-text', tr('hub.feedback'))}
        {side('chat', 'message-square', tr('hub.chat'))}
      </View>
    </If>
  );
}

/** The agent this person works with on this project, an icon; what each means is in its menu. */
function ModeMenu() {
  return (
    <Picker
      compact
      wide
      chevron={false}
      align="end"
      size="sm"
      label={tr('hub.mode')}
      value={agentMode()}
      items={[
        { value: 'builtin', title: tr('hub.mode_builtin'), icon: 'bot' },
        { value: 'mcp', title: tr('hub.mode_mcp'), icon: 'plug' },
      ]}
      onChange={(v) => setAgentMode(v as AgentMode)}
      testID="hub-mode"
    />
  );
}

function Hub() {
  return (
    <View class="flex-1" testID="feedback-hub">
      {/* the first run asks which agent, wherever the person looks first */}
      <ChatAgentChoice />
      <If when={hubShown() === 'chat'} else={<FeedbackPane />}>
        <ChatPane />
      </If>
    </View>
  );
}

onScope(() => {
  registerPanel({
    id: 'chat',
    get title() {
      return tr('panel.hub');
    },
    icon: 'message-square-text',
    place: 'side',
    order: 10,
    render: () => <Hub />,
    actions: () => (
      <View class="flex-row items-center gap-(--space-1)">
        <Sides />
        {/* the preview follows the agent while it works (follow.tsx): a conversation's matter */}
        <If when={hubShown() === 'chat'}>
          <FollowToggle />
        </If>
        <ModeMenu />
      </View>
    ),
    // what waits for the person: open feedback, and fixes waiting for their look
    badge: waitingCount,
  });
});
