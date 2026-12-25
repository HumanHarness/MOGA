// A test-only entry: the store over a server that holds the project's info until `answer`. `undo` steps back with a
// composition in TSX in front; `separate` does with a project whose definitions still need files of their own. `pick`
// reads an element's values whenever they are out of date, as the motion path does (features/motion-path.tsx).
import { computed, mount, signal, Text, untracked, View } from 'nsh';
import { rpc } from '../api';
import { step } from '../features/undo-step';
import * as store from '../store';
import { paramsVersion } from '../timeline-read';
import { Button } from '../ui/button';

const asked = signal<string[]>([]);
let unseparated = false;
const picked = signal(false);
let release: (() => void) | undefined;
const reply = (result: unknown) => new Response(JSON.stringify({ ok: true, result }), { status: 200, headers: { 'content-type': 'application/json' } });
const project = () => ({ id: 'p', name: 'p', dir: '/p', compositions: [], needsCompositionFiles: unseparated });
const tree = { imports: [], comps: [], root: [], exports: [] };
(globalThis as { fetch: unknown }).fetch = (url: string) => {
  const name = String(url).split('/').at(-1)!;
  asked.update((all) => [...all, name]);
  if (name === 'undo') return Promise.resolve(reply({ message: '撤回：set_format teaser' }));
  if (name === 'read_tsx') return Promise.resolve(reply({ origin: 'start:a', tree, text: '', lines: [] }));
  if (name === 'separate_compositions') {
    unseparated = false;
    return Promise.resolve(reply({}));
  }
  if (name === 'info') return new Promise((resolve) => (release = () => resolve(reply(project()))));
  return Promise.resolve(new Response('{"error":"not in this test"}', { status: 404 }));
};

/** What the picked element's values are asked by: a pick, and whatever puts them out of date (motion-path.tsx valuesOf). */
const Values = () => {
  const values = computed(() => {
    paramsVersion();
    if (picked()) untracked(() => void rpc('element_params', { composition: 'teaser', element: 'title' }).catch(() => {}));
    return picked() ? 'picked' : 'none';
  });
  return <Text>{values()}</Text>;
};

mount(() => (
  <View class="flex-1">
    <Button label="film" onPress={() => store.openTab({ kind: 'tsx', name: 'compositions/teaser.tsx', origin: 'start:a' })} testID="film" />
    <Button
      label="undo"
      onPress={() => {
        asked.set([]);
        void step('undo');
      }}
      testID="undo"
    />
    <Button label="pick" onPress={() => picked.set(true)} testID="pick" />
    <Button label="separate" onPress={() => (unseparated = true)} testID="separate" />
    <Button label="answer" onPress={() => release?.()} testID="answer" />
    <Values />
    <Text>{`asked ${asked().join(' ')}`}</Text>
  </View>
));
