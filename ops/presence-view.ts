// A project agent sees the work, without chat titles, participants' identifiers, device names or sessions.
import { createHash } from 'node:crypto';
import { presenceList } from '../core/sync-patch.ts';
import { participants, readFiles, type Participant } from './presence.ts';

const fingerprint = (id: string) => createHash('sha256').update(id).digest('hex');
type Work = Pick<Participant, 'kind' | 'state' | 'where'>;

function work(input: Work): Work {
  const [p] = presenceList([{ ...input, id: '-', name: '-' }]) ?? [];
  if (!p) throw new Error('Invalid participant');
  const { kind, state } = p;
  const relative = (s: string) => !/^[A-Za-z]:|^[/~]|\\/.test(s) && !s.split('/').includes('..');
  const { composition, elements, t } = p.where ?? {};
  const where = {
    ...(composition && relative(composition) && { composition }),
    ...(elements && { elements: elements.filter(relative) }),
    ...(t !== undefined && { t }),
  };
  return { kind, state, ...(Object.keys(where).length && { where }) };
}

function others(dir: string, caller: string) {
  readFiles(dir);
  return participants(dir)
    .filter((p) => fingerprint(p.id) !== caller)
    .map(work);
}

/** What the agent `id` is told of the others on the project. Its calls run in the one serve, which knows them all. */
export const agentPresence = (dir: string, id: string) => ({ scope: 'studio', participants: others(dir, fingerprint(id)) });
