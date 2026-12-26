// A test-only entry: the app, plus F6, which writes compositions/reply-cut twice (its first and last words change) and
// shows an orchestrator's conversation whose assignment made that change: the orchestrator hands the request on, and
// answers again from the assignment's report.
import { keymap } from 'nsh';
import { rpc, type Chat, type ChatSummary, type Commit } from '../api';
import { chat, chats, openTab, refresh } from '../store';
import '../App';

const NAME = 'reply-cut';
const el = (tag: string, id: string, rest: string) => `<${tag} id="${id}" ${rest} />`;
const words = (id: string, text: string, start: number) =>
  el('Text', id, `text="${text}" start={${start}} duration={2} x={960} y={540} size={96} weight={700} align="center" color="{md.sys.color.on-surface}"`);
const film = (first: string, last: string) => `export default (
  <Composition id="${NAME}" width={1920} height={1080} fps={30} duration={12} seed="classic-blue" variant="tonal-spot" background="{md.sys.color.surface}">
    ${words('first', first, 0)}
    ${words('middle', '一样的', 5)}
    ${words('last', last, 9)}
  </Composition>
);
`;
const DOING = 'cassign0001';
const ASKED = 'corchestra1';
// a write from here is a person's: the history answers that these are the assignment's
const assigned = new Set<string>();
const ask = globalThis.fetch;
(globalThis as { fetch: unknown }).fetch = async (...of: Parameters<typeof fetch>) => {
  const answer = await ask(...of);
  if (!assigned.size || !String(of[0]).endsWith('/history')) return answer;
  const said = (await answer.json()) as { result: Commit[] };
  const result = said.result.map((c) => (assigned.has(c.id) ? { ...c, author: { kind: 'agent', by: { chat: DOING, message: 'mdoing002' } } } : c));
  return new Response(JSON.stringify({ ...said, result }), { status: 200, headers: { 'content-type': 'application/json' } });
};
async function orchestrate() {
  await rpc('put_composition', { name: NAME, tsx: film('开头', '结尾') });
  const checkpoint = (await rpc('history', {}))[0]!.id;
  await rpc('put_composition', { name: NAME, tsx: film('新的开头', '新的结尾') });
  const made = (await rpc('history', {}))[0]!.id;
  openTab({ kind: 'tsx', name: `compositions/${NAME}.tsx` });
  assigned.add(made);
  await refresh();
  const at = new Date().toISOString();
  const row = { engine: 'deepseek', createdAt: at };
  chats.set([{ ...chats()[0]!, id: DOING, title: '改字', parent: ASKED } as ChatSummary]);
  chat.set({
    ...row,
    id: ASKED,
    title: '换两句话',
    orchestrator: true,
    messages: [
      { id: 'masked001', role: 'user', text: '开头和结尾换两句话', at },
      { id: 'mhanded02', role: 'agent', text: '交给一个任务去改。', at, status: 'done', checkpoint },
      { id: 'mreport03', role: 'user', text: '改字：done', at, from: 'report' },
      { id: 'manswer04', role: 'agent', text: '两句都换好了。', at, status: 'done', checkpoint: made },
    ],
  } as Chat);
}
keymap.bind({ f6: () => void orchestrate() }, { when: 'always' });
