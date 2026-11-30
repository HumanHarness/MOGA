import { mount, signal, Text } from 'nsh';
import { AbstractChat, DefaultChatTransport, type ChatState, type ChatStatus, type UIMessage } from 'ai';
const log = signal('start');
class State implements ChatState<UIMessage> {
  messages: UIMessage[] = [];
  status: ChatStatus = 'ready';
  error: Error | undefined;
  pushMessage = (m: UIMessage) => {
    this.messages = [...this.messages, m];
  };
  popMessage = () => {
    this.messages = this.messages.slice(0, -1);
  };
  replaceMessage = (i: number, m: UIMessage) => {
    this.messages = this.messages.map((x, k) => (k === i ? m : x));
    log.set(JSON.stringify(m.parts));
  };
  snapshot = <T,>(t: T): T => JSON.parse(JSON.stringify(t));
}
class Chat extends AbstractChat<UIMessage> {}
const chat = new Chat({ state: new State(), transport: new DefaultChatTransport({ api: 'http://localhost:8798/' }) });
chat.sendMessage({ text: 'hi' }).then(
  () =>
    log.set(
      'done ' +
        chat.status +
        ' ' +
        String(chat.error) +
        ' ' +
        typeof TextDecoderStream +
        ' ' +
        typeof TransformStream +
        ' ' +
        JSON.stringify(chat.messages.at(-1)?.parts),
    ),
  (e) => log.set('error ' + String(e)),
);
mount(() => <Text testID="log">{log()}</Text>);
