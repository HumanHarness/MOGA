// A project agent sees the work, without chat titles, participants' identifiers, device names or sessions.
import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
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

// A shared or moved output directory must never bridge two projects.
function ownFolder(dir: string) {
  const folder = path.join(dir, 'out', 'presence');
  return fs.realpathSync(folder) === path.join(fs.realpathSync(dir), 'out', 'presence');
}

function others(dir: string, caller: string) {
  readFiles(dir);
  return participants(dir)
    .filter((p) => fingerprint(p.id) !== caller)
    .map(work);
}

// The Studio and desktop chat have different processes. Their only shared channel here
// is the open project's out/presence. Watch its directory timestamp once per project.
// Native recursive watch events may skip short-lived files. Nothing enters the room.
const watching = new Map<string, () => void>();

export function watchPresenceRequests(dir: string, open: boolean) {
  const folder = path.join(dir, 'out', 'presence');
  const prior = watching.get(folder);
  if (!open) {
    if (prior) fs.unwatchFile(folder, prior);
    watching.delete(folder);
    return;
  }
  if (prior) return;
  const check = () => {
    try {
      if (!ownFolder(dir)) return;
      for (const file of fs.readdirSync(folder)) {
        const match = /^([a-f0-9]{64})-[a-f0-9-]{36}\.ask$/.exec(file);
        if (!match) continue;
        const ask = path.join(folder, file);
        const stat = fs.lstatSync(ask);
        if (!stat.isFile() || fs.existsSync(ask + '.reply') || Date.now() - stat.mtimeMs > 3000) continue;
        const reply = ask + '.reply';
        fs.writeFileSync(reply, JSON.stringify(others(dir, match[1]!)), { flag: 'wx', mode: 0o600 });
        // Collect a reply even if the caller crashed before reading it.
        setTimeout(() => {
          try {
            if (ownFolder(dir)) fs.rmSync(reply, { force: true });
          } catch {}
        }, 3000).unref();
      }
    } catch {
      // The directory may not exist yet or the caller may have left.
    }
  };
  watching.set(folder, check);
  fs.watchFile(folder, { interval: 150, persistent: false }, check);
  check();
}

export async function agentPresence(dir: string, id: string, host: boolean) {
  const caller = fingerprint(id);
  if (host) return { scope: 'studio', participants: others(dir, caller) };
  // Desktop chat and stdio MCP run in a different process. Never treat silence as an empty Studio.
  const ask = path.join(dir, 'out', 'presence', caller + '-' + randomUUID() + '.ask');
  try {
    if (!ownFolder(dir)) return { scope: 'local-agents', participants: [] };
    fs.writeFileSync(ask, '', { flag: 'wx', mode: 0o600 });
    try {
      for (let i = 0; i < 30; i++) {
        await new Promise((resolve) => setTimeout(resolve, 40));
        if (fs.existsSync(ask + '.reply')) {
          const list = JSON.parse(fs.readFileSync(ask + '.reply', 'utf8')) as Work[];
          return { scope: 'studio', participants: list.map(work) };
        }
      }
    } finally {
      fs.rmSync(ask, { force: true });
      fs.rmSync(ask + '.reply', { force: true });
    }
  } catch {
    // A read-only project, a missed watch event or an interrupted reply still has the agents' own reports.
  }
  return { scope: 'local-agents', participants: others(dir, caller) };
}
