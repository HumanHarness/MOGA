// The start screen's project list, kept free of the UI so the rules can be tested on their own. The project opened last
// comes first; with nothing typed the list is split by when each was last opened (today, yesterday, the past week,
// earlier; a project found in an indexed folder and never opened here goes with earlier); with words typed there are no
// sections, only the projects whose name or folder holds every word, in the same order.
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
