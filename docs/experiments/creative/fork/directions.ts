type Span = Readonly<{ start: number; end: number }>;
type Caption = Span & Readonly<{ id: string; text: string }>;
type Composition = Readonly<{ name: string; frames: number; elements: readonly Caption[] }>;
type Version = Readonly<{ id: string; parent: string | null; composition: Composition }>;
type Feedback = Readonly<{ at: string; element: string; attribute: 'text'; note: string; verdict?: 'good' | 'bad' }>;
type Direction = Readonly<{
  id: string;
  from: string | null;
  base: string;
  head: string;
  span: Span;
  intent: string;
  feedback: readonly Feedback[];
}>;

function within(scope: Span, span: Span) {
  if (!Number.isSafeInteger(span.start) || !Number.isSafeInteger(span.end) || span.start < scope.start || span.end > scope.end || span.start >= span.end) {
    throw Error('outside range');
  }
}

function caption(version: Version, id: string) {
  const element = version.composition.elements.find((e) => e.id === id);
  if (!element) throw Error('unknown element');
  return element;
}

export function explore(commit: string, input: Composition) {
  const span = Object.freeze({ start: 0, end: input.frames });
  within(span, span);
  const ids = new Set<string>();
  const elements = input.elements.map(({ id, start, end, text }) => {
    if (ids.has(id)) throw Error('duplicate element');
    ids.add(id);
    within(span, { start, end });
    return Object.freeze({ id, start, end, text });
  });
  const composition = Object.freeze({ name: input.name, frames: input.frames, elements: Object.freeze(elements) });
  const versions = new Map<string, Version>([[commit, Object.freeze({ id: commit, parent: null, composition })]]);
  const directions = new Map<string, Direction>();
  const choices: Readonly<{ direction: string; at: string }>[] = [];

  function save(d: Direction) {
    directions.set(d.id, Object.freeze(d));
    return d;
  }
  save({ id: 'original', from: null, base: commit, head: commit, span, intent: 'Original', feedback: Object.freeze([]) });

  function read(id: string) {
    const d = directions.get(id);
    if (!d) throw Error('unknown direction');
    return d;
  }

  function version(id: string, at = read(id).head) {
    const d = read(id);
    let cursor = versions.get(d.head)!;
    while (cursor.id !== at) {
      if (cursor.id === d.base) throw Error('version outside direction');
      cursor = versions.get(cursor.parent!)!;
    }
    return cursor;
  }

  function branch(from: string, at: string, id: string, intent: string, range = read(from).span) {
    version(from, at);
    if (directions.has(id)) throw Error('duplicate direction');
    within(read(from).span, range);
    const span = Object.freeze({ start: range.start, end: range.end });
    return save({ id, from, base: at, head: at, span, intent, feedback: Object.freeze([]) });
  }

  function edit(id: string, expected: string, element: string, text: string) {
    const d = read(id);
    if (d.head !== expected) throw Error('stale head');
    const previous = version(id);
    const target = caption(previous, element);
    within(d.span, target);
    const elements = previous.composition.elements.map((e) => (e === target ? Object.freeze({ ...e, text }) : e));
    const composition = Object.freeze({ ...previous.composition, elements: Object.freeze(elements) });
    const next = commit + '/' + versions.size;
    versions.set(next, Object.freeze({ id: next, parent: expected, composition }));
    return save({ ...d, head: next });
  }

  function comment(id: string, at: string, element: string, note: string, verdict?: Feedback['verdict']) {
    const d = read(id);
    within(d.span, caption(version(id, at), element));
    const entry: Feedback = Object.freeze({ at, element, attribute: 'text', note, ...(verdict ? { verdict } : {}) });
    return save({ ...d, feedback: Object.freeze([...d.feedback, entry]) });
  }

  function choose(direction: string, at: string) {
    version(direction, at);
    choices.push(Object.freeze({ direction, at }));
  }

  return { branch, edit, comment, choose, read, version, list: () => [...directions.values()], choices: () => choices.slice() };
}
