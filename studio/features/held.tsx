// A message sent while the agent answers (agent/held.ts): by default it steers the turn, read before its next step;
// Alt+Enter queues it for a turn of its own. Under the bubble it says which, and one not yet read can be taken back.
import { Text, View } from 'nsh';
import { Button as Press } from 'nsh/base';
import { t as tr } from 'nsh/i18n';
import { rpc, type Message } from '../api';
import { here } from '../scope';
import { chat, draftQuotes, draftRefs, focusRef, withTab } from '../store';
import { Icon } from '../ui/icon';
import { IconButton } from '../ui/button';

/** Sends the message into the turn that is running (steer), or after it (queue); it shows at once, marked. */
export async function sendDuring(text: string, skill: string | undefined, queue: boolean) {
  const w = here();
  const c = chat();
  if (!c) return;
  const f = withTab() ? focusRef() : null;
  const refs = [...(f ? [f] : []), ...draftRefs()];
  const quotes = draftQuotes();
  draftQuotes.set([]);
  draftRefs.set([]);
  const r = await rpc(
    'chat_send',
    {
      chat: c.id,
      text,
      ...(skill ? { skill } : {}),
      ...(refs.length ? { refs } : {}),
      ...(quotes.length ? { quotes } : {}),
      ...(queue ? { queue } : {}),
    },
    w,
  );
  // the conversation's home device runs it: what it said shows once that device answers
  if (!('reply' in r)) return;
  w.run(() => {
    const cur = chat();
    if (cur?.id === c.id) chat.set({ ...cur, messages: [...cur.messages, r.reply] });
  });
}

/** Whether a message sent while the agent answered still waits to go in, so it can be taken back. */
export const waits = (m: Message) => m.later === 'pending' || m.later === 'queued';
/** Takes back a message that still waits: the server drops it and the conversation no longer shows it. */
export async function withdrawMessage(m: Message) {
  const w = here();
  const c = chat();
  if (!c) return;
  await rpc('withdraw_message', { chat: c.id, message: m.id }, w);
  w.run(() => {
    const cur = chat();
    if (cur?.id === c.id) chat.set({ ...cur, messages: cur.messages.filter((x) => x.id !== m.id) });
  });
}

/** Under a message sent while the agent answered: inserted, waiting to be, or queued; the waiting ones can be taken back. */
export function Later(props: { m: Message }) {
  const m = props.m;
  const waiting = waits(m);
  const withdraw = () => withdrawMessage(m);
  return (
    <View class="flex-row items-center gap-(--space-1)" testID={`later-${m.later}`}>
      <Icon name={m.later === 'queued' ? 'clock' : m.later === 'steered' ? 'check' : 'send'} size={14} tone="muted-foreground" />
      <Text class="text-(length:--type-label-small) leading-(--type-label-small-line) text-muted-foreground">{tr(`chat.later_${m.later ?? 'pending'}`)}</Text>
      {waiting ? (
        <Press
          onPress={() => void withdraw()}
          accessibilityLabel={tr('chat.later_withdraw')}
          class="rounded-(--radius-sm) px-(--space-2) py-(--space-1) hover:bg-accent"
          testID={`withdraw-${m.id}`}
        >
          <Text class="text-(length:--type-label-small) leading-(--type-label-small-line) font-medium text-primary">{tr('chat.later_withdraw')}</Text>
        </Press>
      ) : null}
    </View>
  );
}

/** The composer's send, and while the agent answers its stop beside it: send then steers the turn (Alt+Enter queues). */
export function SendButtons(props: { busy: boolean; disabled: boolean; onSend: () => void; onStop: () => void }) {
  return (
    <View class="flex-row items-center gap-(--space-1)">
      {props.busy ? <IconButton icon="square" label={tr('chat.stop')} variant="tonal" onPress={props.onStop} testID="stop" /> : null}
      <IconButton
        icon="send"
        label={tr(props.busy ? 'chat.steer' : 'chat.send')}
        variant="filled"
        onPress={props.onSend}
        disabled={props.disabled}
        testID="send"
      />
    </View>
  );
}
