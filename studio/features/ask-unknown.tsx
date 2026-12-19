// A message sent to the chat's home device whose outcome nobody can confirm (live sync, sync.md#chats): the home
// stopped, or was given up on, after something landed under its lease. It never runs again by itself: the person reads
// the conversation and the changes it brought, then runs it again (chat_send confirm) or gives it up (stop_chat).
import { Text, View } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { rpc, type Message } from '../api';
import { here } from '../scope';
import { chat, openChat, tellError } from '../store';
import { Button } from '../ui/button';
import { errorWords } from './error-words';

/** The run it would be, said in the reply's place: what landed, and the two ways on. */
export function Unknown(props: { m: Message }) {
  const u = () => props.m.unknown!;
  const landed = () => u().commits.reduce((n, c) => n + (c.commits?.length || 1), 0);
  const act = async (how: 'confirm' | 'abandon') => {
    const w = here();
    const c = chat();
    if (!c) return;
    try {
      await (how === 'confirm' ? rpc('chat_send', { chat: c.id, text: '', confirm: u().ask }, w) : rpc('stop_chat', { id: c.id }, w));
      await openChat(c.id);
    } catch (e) {
      w.run(() => tellError(errorWords(e), e));
    }
  };
  return (
    <View class="gap-(--space-2)" testID="ask-unknown">
      {/* the reply's text already says it (with the home's name) when there is one */}
      {props.m.text ? null : (
        <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-destructive">{tr('chat.unknown_outcome')}</Text>
      )}
      <Text class="text-(length:--type-label-small) leading-(--type-label-small-line) text-muted-foreground">
        {landed() ? tr('chat.unknown_landed', { n: landed() }) : tr('chat.unknown_nothing')}
      </Text>
      <View class="flex-row flex-wrap gap-(--space-2)">
        {u().actions.includes('confirm') ? (
          <Button label={tr('chat.unknown_confirm')} icon="rotate-ccw" size="sm" variant="tonal" onPress={() => void act('confirm')} testID="ask-confirm" />
        ) : null}
        {u().actions.includes('abandon') ? (
          <Button label={tr('chat.unknown_abandon')} icon="x" size="sm" variant="text" onPress={() => void act('abandon')} testID="ask-abandon" />
        ) : null}
      </View>
    </View>
  );
}
