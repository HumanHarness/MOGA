// A test-only entry: the conversation pane over a server that answers when the test says. `answer-first` and
// `answer-last` let one request still waiting be answered; `load`, `new`, `open-a`, `open-b` ask, as the project opening, 新对话 and the list do;
// `at-open-a` presses the composer's @ and asks for a in one turn.
import { mount, signal, Text, View } from 'nsh';
import { ChatPane } from '../features/chat';
import * as store from '../store';
import { Button } from '../ui/button';
import { spots } from '../ui/spot';

type Held = { answer: () => void };
const held = signal<Held[]>([]);
let made = 0;
const chat = (id: string) => ({ id, title: id, engine: 'claude', messages: [] });
const row = (id: string) => ({ id, title: id, engine: 'claude', preview: '', status: 'done', at: '2026-12-24T00:00:00.000Z' });
const ANSWERS: Record<string, (input: { id?: string; composition?: string }) => unknown> = {
  list_engines: () => [{ id: 'claude', name: 'Claude', ok: true, models: [] }],
  list_skills: () => [],
  list_chats: () => ['a', 'b'].map(row),
  browse: () => ({ items: [{ kind: 'composition', name: 'cta', title: 'cta', tags: [] }], folders: [] }),
  get_chat: ({ id }) => chat(id!),
  new_chat: ({ composition }) => ({ ...chat(`new-${++made}`), composition }),
};
(globalThis as { fetch: unknown }).fetch = (url: string, init?: { body?: string }) => {
  const name = String(url).split('/').at(-1)!;
  const answer = ANSWERS[name];
  if (!answer) return Promise.resolve(new Response('{"error":"not in this test"}', { status: 404 }));
  const reply = JSON.stringify({ ok: true, result: answer(JSON.parse(init?.body || '{}')) });
  return new Promise((resolve) => {
    const one: Held = {
      answer: () => {
        held.update((all) => all.filter((x) => x !== one));
        resolve(new Response(reply, { status: 200, headers: { 'content-type': 'application/json' } }));
      },
    };
    held.update((all) => [...all, one]);
  });
};

mount(() => (
  <View class="flex-1">
    <View class="flex-row">
      <Button label="load" onPress={() => void store.loadChats()} testID="load" />
      <Button label="new" onPress={() => void store.newChat('claude')} testID="new" />
      <Button label="a" onPress={() => void store.openChat('a')} testID="open-a" />
      <Button label="b" onPress={() => void store.openChat('b')} testID="open-b" />
      <Button
        label="@ a"
        onPress={() => {
          spots().get('composer-at')!.press!();
          void store.openChat('a');
        }}
        testID="at-open-a"
      />
      <Button label="first" onPress={() => held()[0]?.answer()} testID="answer-first" />
      <Button label="last" onPress={() => held().at(-1)?.answer()} testID="answer-last" />
      <Button label="film" onPress={() => store.tabs.set([{ kind: 'tsx', name: 'compositions/teaser.tsx' }])} testID="film" />
    </View>
    <Text class="tabular-nums">{`held ${held().length}`}</Text>
    <Text>{`shown ${store.chat()?.id ?? 'none'}`}</Text>
    <Text>{`about ${store.chat()?.composition ?? 'the project'}`}</Text>
    <ChatPane />
  </View>
));
