// The conversation's header and the list of every conversation: one at a time, with a way back to all of them and a
// new one a click away. Split from chat.tsx.
import { computed, Scroll, signal, Text, View } from 'nsh';
import { Button as Press } from 'nsh/base';
import { copyMcpPrompt, desktopMcpUrl } from './agent-access';
import { IconButton } from '../ui/button';
import { Picker } from '../ui/select';
import { TextField } from '../ui/field';
import { afterYes } from '../ui/ask';
import { RightMenu, type MenuEntries } from '../ui/menu';
import { UNREAD } from '../keep-same';
import { RowSkeleton } from '../ui/skeleton';
import { Dot, Empty } from '../ui/surface';
import { chat, chats, deleteChat, renameChat, sessionsOpen, watchSessions, defaultEngine, engines, newChat, openChat } from '../store';
import type { ChatSummary } from '../api';
import { t as tr } from 'nsh/i18n';
import { ENGINE_NAME } from './chat-message';
import { modeLabel, nested, NewOrchestrator, titleOf } from './assignments';
import { importPicked, importPickedPhotos, toFeedback, type Imported } from './imports';
import { chatOpen, phone } from './phone-mode';

/** Composer's + button: on a phone opens a bottom sheet to choose from Photos or Files; elsewhere picks files directly. */
export function AddFilesButton(props: { onPick: (got: Promise<Imported[]>) => void }) {
  return (
    <If
      when={phone()}
      else={<IconButton icon="plus" label={tr('chat.add_files')} size="sm" onPress={() => props.onPick(importPicked(toFeedback()))} testID="composer-add" />}
    >
      <Picker
        icon="plus"
        label={tr('library.add_assets')}
        items={[
          { value: 'photos', title: tr('library.add_photos'), icon: 'image' },
          { value: 'files', title: tr('library.add_files'), icon: 'plus' },
        ]}
        value=""
        onChange={(v) => props.onPick(v === 'photos' ? importPickedPhotos(toFeedback()) : importPicked(toFeedback()))}
        testID="composer-add"
      />
    </If>
  );
}

/** A chat's name; a new one is named on the server in Chinese (or not at all), so it shows in the language of the Studio. */
export { titleOf };
export const fallbackEngine = () => defaultEngine() ?? chat()?.engine ?? engines().find((e) => e.ok)?.id ?? 'deepseek';
// Like Cursor's chat: one conversation at a time with a way back to all of them, and a new one a click away.
export function Header() {
  const open = () => {
    sessionsOpen.set(true);
    watchSessions();
  };
  return (
    <View class="h-12 flex-row items-center gap-(--space-2) px-(--space-3)">
      <If when={sessionsOpen()} else={<IconButton icon="chevron-left" label={tr('chat.all')} onPress={open} testID="sessions" />}>
        <Text class="pl-(--space-3) text-(length:--type-body-medium) leading-(--type-body-medium-line) font-semibold text-foreground">{tr('chat.all')}</Text>
      </If>
      <View class="flex-1">
        <If when={!sessionsOpen()}>
          <Text class="truncate text-(length:--type-body-medium) leading-(--type-body-medium-line) font-medium text-foreground" testID="chat-title">
            {titleOf(chat()?.title)}
          </Text>
        </If>
      </View>
      {/* on a phone the conversation is a drawer under the stage: down again, the section under it shows */}
      <If when={phone()}>
        <IconButton icon="chevron-down" label={tr('phone.chat_close')} onPress={() => chatOpen.set(false)} testID="phone-chat-close" />
      </If>
      <If when={desktopMcpUrl()}>
        <IconButton icon="copy" label={tr('agent_access.copy')} size="sm" onPress={() => void copyMcpPrompt()} testID="chat-copy-mcp" />
      </If>
      <NewOrchestrator engine={fallbackEngine} />
      <IconButton icon="square-pen" label={tr('chat.new')} onPress={() => newChat(fallbackEngine())} testID="new-chat" />
    </View>
  );
}

export const ago = (iso: string) => {
  const s = (Date.now() - Date.parse(iso)) / 1000;
  if (s < 60) return tr('time.just_now');
  if (s < 3600) return tr('time.minutes_ago', { n: Math.floor(s / 60) });
  if (s < 86400) return tr('time.hours_ago', { n: Math.floor(s / 3600) });
  return tr('time.days_ago', { n: Math.floor(s / 86400) });
};

/** A conversation's right-click menu: open it, rename it (in its row, as its button does), start a new one, or delete
 * it once the person says so. */
function sessionMenu(c: { id: string; title: string }, rename: () => void): MenuEntries {
  return [
    { label: tr('menu.chat.open'), icon: 'chat-spark', onSelect: () => void openChat(c.id), testID: `session-open-${c.id}` },
    { label: tr('menu.chat.rename'), icon: 'pencil-line', onSelect: rename, testID: `session-rename-${c.id}` },
    { label: tr('chat.new'), icon: 'square-pen', onSelect: () => void newChat(fallbackEngine()), testID: `session-new-${c.id}` },
    { type: 'separator' },
    {
      label: tr('menu.chat.delete'),
      icon: 'trash',
      destructive: true,
      onSelect: afterYes({ title: tr('menu.chat.delete_ask', { title: titleOf(c.title) }), body: tr('menu.chat.delete_body'), action: tr('menu.delete') }, () =>
        deleteChat(c.id),
      ),
      testID: `session-delete-${c.id}`,
    },
  ];
}

/** Every conversation, newest first, searchable; the ones an agent is still answering say so. */
export function Sessions() {
  const query = signal('');
  const renaming = signal<string | null>(null);
  const title = signal('');
  const startRename = (c: { id: string; title: string }) => {
    title.set(c.title);
    renaming.set(c.id);
  };
  const shown = computed(() => {
    const q = query().trim().toLowerCase();
    return nested(chats().filter((c) => !q || c.title.toLowerCase().includes(q) || c.preview.toLowerCase().includes(q)));
  });
  return (
    <View class="flex-1 gap-(--space-3) px-(--space-4) pb-(--space-4)">
      <TextField value={query()} onChange={query.set} label={tr('chat.search')} placeholder={tr('chat.search')} icon="search" testID="session-search" />
      <Scroll class="flex-1" contentClass="gap-(--space-2)" testID="session-list">
        <If
          when={shown().length}
          else={
            <If when={chats() !== UNREAD} else={<RowSkeleton testID="sessions-loading" />}>
              <Empty icon="chat-spark" title={tr('chat.none')} body={tr('chat.none_body')} />
            </If>
          }
        >
          <Each of={shown()} key={(c: ChatSummary) => c.id}>
            {(c: () => ChatSummary) => (
              <RightMenu items={() => sessionMenu(c(), () => startRename(c()))} testID={`session-menu-${c().id}`}>
                <View
                  class={`flex-row items-center gap-(--space-2) rounded-(--radius-lg) pr-(--space-2) ${c().parent ? 'ml-(--space-6)' : ''} ${c().id === chat()?.id ? 'bg-secondary-container' : 'hover:bg-surface-container'}`}
                  testID={`session-${c().id}`}
                >
                  <Press
                    onPress={() => openChat(c().id)}
                    class="flex-1 flex-row items-start gap-(--space-4) py-(--space-3) pl-(--space-4)"
                    accessibilityLabel={tr('chat.open', { title: titleOf(c().title) })}
                  >
                    <View class="pt-(--space-2)">
                      <Dot tone={c().status === 'running' ? 'primary' : c().status === 'error' ? 'bad' : 'muted'} />
                    </View>
                    <View class="flex-1 gap-(--space-1)">
                      <If
                        when={renaming() === c().id}
                        else={
                          <Text class="truncate text-(length:--type-body-medium) leading-(--type-body-medium-line) font-medium text-foreground">
                            {titleOf(c().title)}
                          </Text>
                        }
                      >
                        <TextField
                          value={title()}
                          onChange={title.set}
                          autoFocus
                          onSubmit={async () => {
                            await renameChat(c().id, title());
                            renaming.set(null);
                          }}
                          label={tr('chat.name')}
                          testID="session-title"
                        />
                      </If>
                      <Text class="truncate text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">
                        {c().status === 'running' ? tr('chat.answering') : c().preview || tr('chat.no_messages')}
                      </Text>
                      <Text class="tabular-nums text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">{`${c().orchestrator ? tr('chat.orchestrator') : c().parent ? modeLabel(c().mode) + (c().resolved ? ' · ' + tr('chat.resolved') : '') : (ENGINE_NAME[c().engine] ?? c().engine)} · ${tr('chat.count', { n: c().count })} · ${ago(c().last)}`}</Text>
                    </View>
                  </Press>
                  <IconButton icon="type" label={tr('chat.rename', { title: titleOf(c().title) })} size="sm" onPress={() => startRename(c())} />
                  <IconButton icon="trash" label={tr('chat.delete', { title: titleOf(c().title) })} size="sm" onPress={() => deleteChat(c().id)} />
                </View>
              </RightMenu>
            )}
          </Each>
        </If>
      </Scroll>
    </View>
  );
}
