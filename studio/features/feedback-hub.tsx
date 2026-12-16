// 反馈, one panel and one switch on the rail for everything a person tells the agent (docs/decisions/feedback.md
// #feedback-panel): 批注, feedback pinned to what it is about, and 对话, the conversation with the built-in agent.
// Both are the same job, so they share a place instead of taking two. The header holds the two sides as icons (their
// names in tooltips) and the agent the person works with (agent-access.tsx): a person working with an agent outside
// MOGA has no conversation here, so 批注 is all the panel shows.
//
// The panel keeps the conversation's id (`chat`): layouts, the rail's order and what a person took off the rail are
// kept by it. Its header's controls look and act as the preview's do (preview.tsx Toolbar): small icon buttons,
// standard while off and tonal while on or open, a menu opening under its button.
import { signal, Text, View } from 'nsh';
import { Button as Press, Popover } from 'nsh/base';
import { t as tr } from 'nsh/i18n';
import { onScope } from '../scope';
import { registerPanel } from '../panels';
import { Hint, IconButton } from '../ui/button';
import { Icon, type IconName } from '../ui/icon';
import { ChatPane } from './chat';
import { FollowToggle } from './follow';
import { FeedbackPane, waitingCount } from './feedback-panel';
import { agentMode, ChatAgentChoice, hubShown, setAgentMode, type AgentMode } from './agent-access';
import { hubView, type HubView } from './hub-view';

/** The two sides as icons, their names in tooltips; one side alone has no switch. */
function Sides() {
  const side = (v: HubView, icon: 'message-square-text' | 'message-square', label: string) => (
    <IconButton icon={icon} size="sm" variant={hubShown() === v ? 'tonal' : 'standard'} label={label} onPress={() => hubView.set(v)} testID={`hub-${v}`} />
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

const MODES: { mode: AgentMode; icon: IconName; title: string; detail: string }[] = [
  { mode: 'builtin', icon: 'bot', title: 'feedback.to_chat', detail: 'hub.mode_builtin' },
  { mode: 'mcp', icon: 'plug', title: 'feedback.outside', detail: 'hub.mode_mcp' },
];

/** The agent this person works with on this project, as the preview's history button is: an icon that opens a menu
 * under it, where each choice says what it means. */
function ModeMenu() {
  const open = signal(false);
  const now = () => MODES.find((m) => m.mode === agentMode())!;
  return (
    <Popover
      open={open()}
      onOpenChange={({ open: o }) => open.set(o)}
      placement="bottom"
      align="end"
      offset={6}
      margin={8}
      popupClass="w-80 gap-(--space-1) rounded-(--radius-lg) bg-surface-container-high p-(--space-2) shadow-lg"
      trigger={
        <View tooltip={<Hint off={open()}>{`${tr('hub.mode')} · ${tr(now().title)}`}</Hint>}>
          <IconButton
            icon={now().icon}
            label={tr('hub.mode')}
            size="sm"
            variant={open() ? 'tonal' : 'standard'}
            onPress={() => open.set(!open())}
            testID="hub-mode"
          />
        </View>
      }
    >
      {MODES.map((m) => (
        <Press
          onPress={() => {
            setAgentMode(m.mode);
            open.set(false);
          }}
          selected={agentMode() === m.mode}
          accessibilityLabel={tr(m.title)}
          class="flex-row items-center gap-(--space-3) rounded-(--radius) px-(--space-3) py-(--space-2) hover:bg-accent selected:bg-secondary-container"
          testID={`hub-mode-${m.mode}`}
        >
          <Icon name={m.icon} size={20} tone={agentMode() === m.mode ? 'on-secondary-container' : 'muted-foreground'} />
          <View class="min-w-0 flex-1">
            <Text class="text-(length:--type-body-medium) leading-(--type-body-medium-line) font-medium text-foreground">{tr(m.title)}</Text>
            <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">{tr(m.detail)}</Text>
          </View>
          <If when={agentMode() === m.mode}>
            <Icon name="check" size={18} tone="on-secondary-container" />
          </If>
        </Press>
      ))}
    </Popover>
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
