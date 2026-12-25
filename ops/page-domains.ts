// The domains a project lets its `<Html>` pages read from (moga.json `pageDomains`; core/page-domains.ts says the
// rules), and which of them this device has shown the person: a project that came from elsewhere, or one a collaborator
// added a domain to, has some that were never seen here, and the Studio says them once (studio/features/page-domains.tsx).
import fs from 'node:fs';
import path from 'node:path';
import type { PageDomains } from '../core/page-domains.ts';
import { domainsIn, MOST_DOMAINS, pageDomain } from '../core/page-domains.ts';
import type { Project } from './project.ts';
import { home } from './projects.ts';
import { exclusive } from './history.ts';
import { writeFileAtomic } from './write-atomic.ts';

const seenFile = () => path.join(home(), 'page-domains.json');
/** A project folder as this device names it once links are followed, so two paths to one folder are one entry. */
const key = (dir: string) => {
  try {
    return fs.realpathSync(dir);
  } catch {
    return path.resolve(dir);
  }
};
function readSeen(): Record<string, string[]> {
  try {
    const m = JSON.parse(fs.readFileSync(seenFile(), 'utf8'));
    return m && typeof m === 'object' ? m : {};
  } catch {
    return {};
  }
}
function writeSeen(dir: string, domains: string[]) {
  const all = readSeen();
  if (domains.length) all[key(dir)] = domains;
  else delete all[key(dir)];
  fs.mkdirSync(home(), { recursive: true });
  writeFileAtomic(seenFile(), JSON.stringify(all, null, 2) + '\n');
}

const configFile = (dir: string) => path.join(dir, 'moga.json');
const configOf = (dir: string): Record<string, unknown> => (fs.existsSync(configFile(dir)) ? JSON.parse(fs.readFileSync(configFile(dir), 'utf8')) : {});

/** The project's domains, and those of them not shown on this device yet. */
export function pageDomains(dir: string): PageDomains {
  const domains = domainsIn(configOf(dir));
  const seen = new Set(readSeen()[key(dir)]);
  return { domains, unseen: domains.filter((d) => !seen.has(d)) };
}

/** Adds and takes away domains. What is added here was chosen here, so it is seen; the others stay as they were. */
export async function changePageDomains(p: Project, i: { add?: string[]; remove?: string[] }): Promise<PageDomains> {
  const add = (i.add ?? []).map(pageDomain);
  const gone = new Set((i.remove ?? []).map((d) => d.trim().toLowerCase()));
  if (!add.length && !gone.size) return pageDomains(p.dir);
  await exclusive(p, () => {
    const { pageDomains: _was, ...rest } = configOf(p.dir);
    const now = [...new Set([...domainsIn({ pageDomains: _was }).filter((d) => !gone.has(d)), ...add])].sort();
    if (now.length > MOST_DOMAINS) throw new Error(`a project's pages read from ${MOST_DOMAINS} domains at most`);
    writeFileAtomic(configFile(p.dir), JSON.stringify(now.length ? { ...rest, pageDomains: now } : rest, null, 2) + '\n');
    const seen = new Set([...(readSeen()[key(p.dir)] ?? []), ...add]);
    writeSeen(
      p.dir,
      now.filter((d) => seen.has(d)),
    );
  });
  return pageDomains(p.dir);
}

/** The person has read these. Only what they were shown: a domain a collaborator added meanwhile is still to be shown. */
export function pageDomainsSeen(dir: string, shown: string[]): PageDomains {
  const seen = new Set([...(readSeen()[key(dir)] ?? []), ...shown]);
  writeSeen(
    dir,
    domainsIn(configOf(dir)).filter((d) => seen.has(d)),
  );
  return pageDomains(dir);
}
