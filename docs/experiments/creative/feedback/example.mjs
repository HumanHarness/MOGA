import { change, judge, preserve, read } from './judgement.mts';

const version = (gap) => ({ elements: new Map([['launch/title', gap]]) });
const history = new Map([
  ['v1', version(12)],
  ['v2', version(32)],
  ['v3', version(20)],
]);
const mei = { kind: 'person', user: { id: 'p1', name: 'Mei' } };
const agent = { kind: 'agent', user: { id: 'p1', name: 'Mei' } };
const input = {
  id: 'f1',
  by: mei,
  at: '2026-12-14T08:00:00Z',
  target: { composition: 'launch', element: 'title', t: 1.2 },
  before: 'v1',
  after: 'v2',
  verdict: 'good',
  reason: 'The gap lets me read the title separately from the price.',
};
const open = judge(history, input);
const resolved = change(open, {
  by: agent,
  at: '2026-12-14T08:01:00Z',
  status: 'resolved',
  text: 'Kept the title spacing.',
});
const reopened = change(resolved, {
  by: mei,
  at: '2026-12-14T08:02:00Z',
  status: 'open',
  text: 'Check the gap again in v3.',
});
const person = { by: mei, at: '2026-12-14T08:03:00Z' };
const choices = [
  { kind: 'Example' },
  { kind: 'proposal', id: 'title-gap', min: 28 },
  { kind: 'Note', id: 'spacing', destination: 'v3', text: 'Leave room between the title and price.' },
];

if (import.meta.main)
  console.log(
    JSON.stringify(
      {
        feedback: read(history, reopened, 'v3', 'v3'),
        alternatives: choices.map((choice) => preserve(history, reopened, person, choice)),
      },
      null,
      2,
    ),
  );

export { history, input, open, resolved, reopened, person, agent, choices };
