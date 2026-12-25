// A test-only entry: the list of conversations, read again when the test says, with nothing new in it (`same`) or with
// one conversation further on (`further`).
import { mount, View } from 'nsh';
import type { ChatSummary } from '../api';
import { Sessions } from '../features/chat-sessions';
import { chats } from '../store';
import { Button } from '../ui/button';

const read = (said: string) =>
  Array.from({ length: 6 }, (_, i) => ({
    id: `c${i}`,
    title: `conversation ${i}`,
    engine: 'claude',
    preview: i === 2 ? said : `about ${i}`,
    status: 'done',
    count: 2,
    last: '2026-12-24T00:00:00.000Z',
  })) as unknown as ChatSummary[];
chats.set(read('at first'));

mount(() => (
  <View class="flex-1">
    <Button label="same" onPress={() => chats.set(read('at first'))} testID="same" />
    <Button label="further" onPress={() => chats.set(read('further on'))} testID="further" />
    <Sessions />
  </View>
));
