// What a change did, between two versions: read once per from..to, again after every decision, and for the change compare
// mode looks at whenever the project's newest version moves on (store.ts loadVersions): what its elements are now, and
// which of its fields a later edit changed again, go with it.
import { rpc, type Changes } from './api';
import { untracked } from 'nsh';
import { here, perScope, scoped } from './scope';

export const changes = scoped<Record<string, Changes>>({});
/** The reads under way, by change. */
const asked = perScope(() => new Map<string, Promise<Changes | null>>());
export const keyOf = (from: string, to: string) => `${from}..${to}`;
export async function loadChanges(from: string, to: string) {
  const w = here();
  const [own, key] = [asked(w), keyOf(from, to)];
  const answer = rpc('changes', { from, to }, w).catch(() => null);
  own.set(key, answer);
  const c = await answer;
  if (own.get(key) === answer) own.delete(key);
  if (c) w.run(() => changes.set({ ...changes(), [key]: c }));
  return c;
}
/** What a change did as it is known: read before, being read, or read now. Null when it could not be read. */
export async function knownChanges(from: string, to: string): Promise<Changes | null> {
  const key = keyOf(from, to);
  return untracked(changes)[key] ?? asked().get(key) ?? loadChanges(from, to);
}
