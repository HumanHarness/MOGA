// What an operation that otherwise works on a project answers before one is picked: a search for only what is no
// project's, or a look at files of this computer. An agent finds the person's footage before it makes the project.
import type { In, Operation } from '../operation.ts';
import { checkedInput } from './coerce.ts';

/** The projects, the files on this computer, MOGA Hub and MOGA's own guides. */
const ANYWHERE = new Set(['project', 'computer_file', 'hub_package', 'hub_item', 'skill']);

export function asksNoProject(op: Operation | undefined, input: unknown): boolean {
  if (!op || !input || typeof input !== 'object') return false;
  if (op.name === 'look') return (input as In).file !== undefined;
  if (op.name !== 'search') return false;
  const { ref, kind } = checkedInput(op, structuredClone(input) as In);
  if (ref !== undefined) return [ref].flat().every((r) => /^(skill|hub_package):/.test(String(r)));
  const kinds = [kind ?? []].flat() as string[];
  return kinds.length > 0 && kinds.every((k) => ANYWHERE.has(k));
}
