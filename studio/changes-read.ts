// What a change did, between two versions: read once per from..to, again after every decision, and for the change compare
// mode looks at whenever the project's newest version moves on (store.ts loadVersions): what its elements are now, and
// which of its fields a later edit changed again, go with it.
import { rpc, type Changes } from './api';
import { here, scoped } from './scope';

export const changes = scoped<Record<string, Changes>>({});
export const keyOf = (from: string, to: string) => `${from}..${to}`;
export async function loadChanges(from: string, to: string) {
  const w = here();
  const c = await rpc('changes', { from, to }, w).catch(() => null);
  if (c) w.run(() => changes.set({ ...changes(), [keyOf(from, to)]: c }));
  return c;
}
