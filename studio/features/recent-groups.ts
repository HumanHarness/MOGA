// The start screen's project list, kept free of the UI so the rules can be tested on their own. The project opened last
// comes first; with nothing typed the list is split by when each was last opened (today, yesterday, the past week,
// earlier; a project found in an indexed folder and never opened here goes with earlier); with words typed there are no
// sections, only the projects whose name or folder holds every word, in the same order. The person's cloud projects join
// it (withCloud): one on this computer marks its row (cloud), one that is not gets a row of its own, at when it was
// last saved, so the list and its search cover both.
export type Opened = { name: string; dir: string; openedAt: string };
export type When = 'today' | 'yesterday' | 'week' | 'older';
export const WHENS: When[] = ['today', 'yesterday', 'week', 'older'];

/** Last opened first; never opened last, by name. */
export const byOpened = <P extends Opened>(list: P[]) => [...list].sort((a, b) => b.openedAt.localeCompare(a.openedAt) || a.name.localeCompare(b.name));

/** When a project was last opened, by the local calendar day. */
export function whenOf(openedAt: string, now: Date): When {
  const t = Date.parse(openedAt);
  if (!Number.isFinite(t)) return 'older';
  const midnight = +new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (t >= midnight) return 'today';
  if (t >= midnight - 86400e3) return 'yesterday';
  if (t >= midnight - 6 * 86400e3) return 'week';
  return 'older';
}

/** The sections in order, only those with a project in them; each keeps the order it is given (byOpened's). */
export function groupByOpened<P extends Opened>(list: P[], now: Date): { when: When; projects: P[] }[] {
  return WHENS.map((when) => ({ when, projects: list.filter((p) => whenOf(p.openedAt, now) === when) })).filter((g) => g.projects.length);
}

/** The projects whose name or folder holds every word typed, ignoring case. */
export function filterProjects<P extends Opened>(list: P[], query: string): P[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return byOpened(list).filter((p) => {
    const text = `${p.name}\n${p.dir}`.toLowerCase();
    return words.every((w) => text.includes(w));
  });
}

/** A cloud project as cloud_projects lists it: dir when it is on this computer. */
export type CloudOwn = { id: string; name: string; dir?: string; updated: string; latestSize: number; space?: string; cover?: string };
/** A row of the list: a project on this computer, its cloud project's id in cloud when it has one; or a cloud project
 * not on this computer (remote: its row opens it from the cloud), its dir empty. */
export type Row<P> = (P & { cloud?: string; remote?: undefined }) | (Opened & { id: string; cloud: string; remote: CloudOwn });

/** The projects on this computer with the person's cloud projects: each local one bound to a cloud project (the same
 * folder) marked with its id, every other cloud project a row of its own, last saved as when it was opened. */
export function withCloud<P extends Opened & { id: string }>(local: P[], cloud: CloudOwn[]): Row<P>[] {
  const byDir = new Map(cloud.filter((c) => c.dir).map((c) => [c.dir!, c.id]));
  const here = new Set(local.map((p) => p.dir));
  const rows: Row<P>[] = local.map((p) => (byDir.has(p.dir) ? { ...p, cloud: byDir.get(p.dir)! } : p));
  for (const c of cloud) {
    if (c.dir && here.has(c.dir)) continue;
    rows.push({ id: `cloud:${c.id}`, name: c.name, dir: '', openedAt: c.updated, cloud: c.id, remote: c });
  }
  return rows;
}
