// An orchestrator and its assignments in the conversation (Layout A): the assignments a reply started, as cards that
// open each one; under the person's message, the assignments it went to; the line of reports as they come back; above an assignment, the way back to its orchestrator, its
// mode and resolving it; and the chat list with each assignment under its orchestrator.
import { computed, Text, View } from 'nsh';
import { Button as Press } from 'nsh/base';
import { t as tr } from 'nsh/i18n';
import { Button, IconButton } from '../ui/button';
import { Chip } from '../ui/chip';
import { Dot } from '../ui/surface';
import { Icon } from '../ui/icon';
import { rpc, type Chat, type ChatSummary, type Message } from '../api';
import { here } from '../scope';
import { orchestratorOn } from './orchestration';
import { chat, chats, engines, newChat, openChat, reloadChats, sessionsOpen } from '../store';

/** A chat's name; a new one is named on the server in Chinese (or not at all), so it shows in the language of the Studio. */
export const titleOf = (t?: string) => (!t || t === '新对话' ? tr('chat.new') : t);

/** A chat's mode as a word: compose, edit, or (none) design. */
export const modeLabel = (m?: string) =>
  tr(m === 'compose' || m === 'lite' ? 'chat.mode_compose' : m === 'edit' || m === 'cut' ? 'chat.mode_edit' : 'chat.mode_design');
const toneOf = (status: string) => (status === 'running' ? 'primary' : status === 'error' ? 'bad' : 'muted') as 'primary' | 'bad' | 'muted';

/** Above an assignment's conversation: the orchestrator it works for (a press goes back), its mode, and resolving it. */
export function AssignmentBar() {
  const parent = () => chats().find((c) => c.id === chat()?.parent);
  return (
    <If when={chat()?.parent && !sessionsOpen()}>
      <View class="flex-row items-center gap-(--space-2) px-(--space-3) pb-(--space-2)" testID="assignment-bar">
        <Press
          onPress={() => openChat(chat()!.parent!)}
          accessibilityLabel={tr('chat.back_to', { title: titleOf(parent()?.title) })}
          class="flex-1 flex-row items-center gap-(--space-2) rounded-(--radius-sm) px-(--space-2) py-(--space-1) hover:bg-accent"
          testID="back-to-orchestrator"
        >
          <Icon name="split" size={16} tone="primary" />
          <Text class="truncate text-(length:--type-label-medium) leading-(--type-label-medium-line) font-medium text-primary">
            {tr('chat.back_to', { title: titleOf(parent()?.title) })}
          </Text>
        </Press>
        <Chip label={modeLabel(chat()?.mode)} size="sm" />
        <Button
          label={chat()?.resolved ? tr('chat.reopen') : tr('chat.resolve')}
          icon={chat()?.resolved ? 'rotate-ccw-clock' : 'check'}
          variant="text"
          size="sm"
          onPress={() => void resolveAssignment(chat()!, !!chat()?.resolved)}
          testID="resolve-assignment"
        />
      </View>
    </If>
  );
}

/** The assignments an orchestrator's reply started or sent on, as cards in the conversation: each says how it is
 * going and what it last said, and opens its own conversation, where the person may talk to it directly. */
export function Assignments(props: { m: Message }) {
  const shown = computed(() => {
    const kids = chats().filter((c) => c.parent === chat()?.id);
    const ids = (props.m.tools ?? []).flatMap((t) => {
      const i = (t.input ?? {}) as { title?: string; chat?: string };
      if (t.ok === false) return [];
      if (t.name === 'send_to_assignment') return i.chat ? [i.chat] : [];
      if (t.name !== 'create_assignment') return [];
      // a new assignment is the orchestrator's conversation of that title made at this reply or after it
      const made = kids.filter((c) => c.title === i.title && c.createdAt >= props.m.at).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
      return made[0] ? [made[0].id] : [];
    });
    return [...new Set(ids)].map((id) => kids.find((c) => c.id === id)).filter((c): c is ChatSummary => !!c);
  });
  return (
    <If when={shown().length}>
      <View class="gap-(--space-2)" testID="assignments">
        {shown().map((a) => (
          <Press
            onPress={() => openChat(a.id)}
            accessibilityLabel={tr('chat.open', { title: titleOf(a.title) })}
            class="flex-row items-center gap-(--space-3) rounded-(--radius-lg) bg-surface-container px-(--space-4) py-(--space-3) hover:bg-surface-container-high"
            testID={`assignment-${a.id}`}
          >
            <Dot tone={a.resolved ? 'good' : toneOf(a.status)} />
            <View class="flex-1 gap-(--space-1)">
              <Text class="truncate text-(length:--type-body-medium) leading-(--type-body-medium-line) font-medium text-foreground">{titleOf(a.title)}</Text>
              <Text class="truncate text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">
                {a.status === 'running' ? tr('chat.answering') : a.resolved ? tr('chat.resolved') : a.preview || tr('chat.no_messages')}
              </Text>
            </View>
            <Chip label={modeLabel(a.mode)} size="sm" />
          </Press>
        ))}
        {shown()
          .filter((a) => a.asking?.length)
          .map((a) => (
            <AssignmentAsk a={a} />
          ))}
      </View>
    </If>
  );
}

/** Questions an assignment's turn waits on the person for, shown on its orchestrator's conversation: they open the
 * assignment, where they are answered. */
function AssignmentAsk(props: { a: ChatSummary }) {
  const a = props.a;
  return (
    <View
      class="flex-row items-center gap-(--space-3) rounded-(--radius-lg) bg-secondary-container px-(--space-4) py-(--space-3)"
      testID={`assignment-ask-${a.id}`}
    >
      <Text class="flex-1 text-(length:--type-body-small) leading-(--type-body-small-line) text-on-secondary-container">{`${titleOf(a.title)} · ${tr('chat.questions')}`}</Text>
      <Button label={tr('chat.answer_now')} size="sm" onPress={() => openChat(a.id)} testID="assignment-ask-open" />
    </View>
  );
}

/** The reports of an orchestrator's assignments, as they reach it: a line with each one, to open. */
export function Reports(props: { m: Message }) {
  return (
    <View class="flex-row flex-wrap items-center gap-(--space-2)" testID="reports">
      <Icon name="split" size={16} tone="muted-foreground" />
      <Text class="text-(length:--type-label-medium) leading-(--type-label-medium-line) text-muted-foreground">{tr('chat.reports')}</Text>
      {(props.m.reports ?? []).map((r, i) => (
        <Chip
          testID={`report-${i}`}
          label={r.title}
          icon={r.status === 'error' ? 'x' : 'check'}
          tone={r.status === 'error' ? 'bad' : 'good'}
          size="sm"
          onPress={() => void openChat(r.chat)}
        />
      ))}
    </View>
  );
}

/** The chat list with each orchestrator's assignments under it, the open ones first. */
export function nested(hit: ChatSummary[]): ChatSummary[] {
  const kids = (id: string) => hit.filter((c) => c.parent === id).sort((a, b) => Number(!!a.resolved) - Number(!!b.resolved));
  return hit.filter((c) => !c.parent || !hit.some((p) => p.id === c.parent)).flatMap((c) => [c, ...kids(c.id)]);
}

/** A new orchestrator, in the chat's header, once orchestrators are turned on in Settings (experimental). It plans with
 * DeepSeek or a model service: the one the composer is on when it is one, else the first ready; none ready, no button. */
export function NewOrchestrator(props: { engine: () => string }) {
  const on = () =>
    [props.engine(), 'deepseek', 'api'].find((id) => (id === 'deepseek' || id === 'api') && engines().some((e) => e.id === id && e.ok)) as
      | 'deepseek'
      | 'api'
      | undefined;
  return (
    <If when={orchestratorOn() && on()}>
      <IconButton icon="split" label={tr('chat.new_orchestrator')} onPress={() => newChat(on()!, {}, true)} testID="new-orchestrator" />
    </If>
  );
}

/** Under a message of the person's to an orchestrator: the assignments it went to, each opening its conversation. */
export function RoutedTo(props: { m: Message }) {
  const kids = computed(() => new Map(chats().map((c) => [c.id, c])));
  return (
    <View class="max-w-full flex-row flex-wrap items-center justify-end gap-(--space-1) px-(--space-2)" testID="routed-to">
      <Icon name="send" size={14} tone="muted-foreground" />
      {(props.m.to ?? []).map((r) => (
        <Press
          onPress={() => openChat(r.chat)}
          accessibilityLabel={tr('chat.open', { title: titleOf(kids().get(r.chat)?.title ?? r.title) })}
          class="rounded-(--radius-sm) px-(--space-2) py-(--space-1) hover:bg-accent"
          testID={`routed-${r.chat}`}
        >
          <Text class="text-(length:--type-label-small) leading-(--type-label-small-line) text-muted-foreground">
            {tr(r.how === 'started' ? 'chat.routed_started' : 'chat.routed_sent', { title: titleOf(kids().get(r.chat)?.title ?? r.title) })}
          </Text>
        </Press>
      ))}
    </View>
  );
}

/** Who wrote a message of the person's side: the person, or the orchestrator that sent it to its assignment. */
export const sender = (m: Message) => tr(m.from === 'orchestrator' ? 'chat.orchestrator' : 'chat.me');

/** Resolves an orchestrator's assignment (it leaves the open list and gives up what it owns), or reopens it. */
export async function resolveAssignment(c: Chat, reopen = false) {
  const w = here();
  await rpc('resolve_assignment', { orchestrator: c.parent, chat: c.id, ...(reopen ? { reopen } : {}) }, w);
  const [saved] = await Promise.all([rpc('get_chat', { id: c.id }, w), reloadChats(w)]);
  w.run(() => chat()?.id === c.id && chat.set(saved));
}
