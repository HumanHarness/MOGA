type Who = { kind: 'person' | 'agent'; user: { id: string; name: string } };
type Stamp = { by: Who; at: string };
type Target = { composition: string; element: string; t: number };
type Version = { elements: Map<string, number> };
type History = Map<string, Version>;
type Verdict = 'good' | 'bad' | 'undecided';
type Change = Stamp & { status: 'open' | 'resolved'; text: string };
type Input = Stamp & {
  id: string;
  target: Target;
  before: string;
  after: string;
  reason: string;
  verdict: Verdict;
};
type Choice = { kind: 'Example' } | { kind: 'proposal'; id: string; min: number } | { kind: 'Note'; id: string; text: string; destination: string };

function lookup(history: History, version: string, target: Target) {
  const record = history.get(version);
  if (!record) return { version, state: 'unavailable' } as const;
  const value = record.elements.get(target.composition + '/' + target.element);
  if (value === undefined) return { version, state: 'gone' } as const;
  return { version, state: 'present', value } as const;
}

export function judge(history: History, input: Input) {
  const { before, after, ...feedback } = structuredClone(input);
  if (!feedback.reason.trim() || !['good', 'bad', 'undecided'].includes(feedback.verdict)) throw Error('Invalid judgement');
  const from = lookup(history, before, feedback.target);
  const to = lookup(history, after, feedback.target);
  if (from.state !== 'present' || to.state !== 'present') throw Error('Cannot capture comparison');
  return {
    ...feedback,
    judgedVersion: after,
    feature: 'layout.gap',
    before: { version: before, value: from.value },
    after: { version: after, value: to.value },
    status: 'open' as Change['status'],
    thread: [] as Change[],
  };
}
type Feedback = ReturnType<typeof judge>;

export function change(feedback: Feedback, reply: Change) {
  if (feedback.status === reply.status) throw Error('Already ' + reply.status);
  return { ...feedback, status: reply.status, thread: [...feedback.thread, structuredClone(reply)] };
}

export function read(history: History, feedback: Feedback, current: string, adopted: string | null) {
  const at = (version: string) => lookup(history, version, feedback.target);
  const now = at(current);
  return structuredClone({
    ...feedback,
    adopted,
    current: now,
    availability: { before: at(feedback.before.version).state, after: at(feedback.after.version).state },
    reopened: feedback.status === 'open' && feedback.thread.length > 0,
    lapsed: feedback.status === 'open' && now.state === 'gone',
  });
}

export function preserve(history: History, feedback: Feedback, actor: Stamp, choice: Choice) {
  if (actor.by.kind !== 'person') throw Error('Person required');
  const { id, after, target, verdict, reason, feature } = feedback;
  const origin = structuredClone({ ...actor, feedback: id, version: after.version });
  if (choice.kind === 'Note') {
    if (!choice.text.trim() || lookup(history, choice.destination, target).state !== 'present') throw Error('Check Note text and destination');
    return { origin, destination: choice.destination, composition: target.composition, Note: { id: choice.id, text: choice.text, about: target.element } };
  }
  if (verdict === 'undecided') throw Error('Explicit verdict required');
  if (choice.kind === 'proposal') {
    if (!Number.isFinite(choice.min) || after.value >= choice.min !== (verdict === 'good')) throw Error('Bound conflicts with judgement');
    return { origin, proposal: { id: choice.id, feature, min: choice.min } };
  }
  if (choice.kind !== 'Example') throw Error('Choose what to preserve');
  if (lookup(history, after.version, target).state !== 'present') throw Error('Judged version unavailable');
  return { origin, Example: { ...target, version: after.version, verdict, reason, [feature]: after.value } };
}
