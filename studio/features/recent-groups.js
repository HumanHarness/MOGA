export const WHENS = ['today', 'yesterday', 'week', 'older'];
/** Last opened first; never opened last, by name. */
export const byOpened = (list) => [...list].sort((a, b) => b.openedAt.localeCompare(a.openedAt) || a.name.localeCompare(b.name));
/** When a project was last opened, by the local calendar day. */
export function whenOf(openedAt, now) {
    const t = Date.parse(openedAt);
    if (!Number.isFinite(t))
        return 'older';
    const midnight = +new Date(now.getFullYear(), now.getMonth(), now.getDate());
    if (t >= midnight)
        return 'today';
    if (t >= midnight - 86400e3)
        return 'yesterday';
    if (t >= midnight - 6 * 86400e3)
        return 'week';
    return 'older';
}
/** The sections in order, only those with a project in them; each keeps the order it is given (byOpened's). */
export function groupByOpened(list, now) {
    return WHENS.map((when) => ({ when, projects: list.filter((p) => whenOf(p.openedAt, now) === when) })).filter((g) => g.projects.length);
}
/** The projects whose name or folder holds every word typed, ignoring case. */
export function filterProjects(list, query) {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    return byOpened(list).filter((p) => {
        const text = `${p.name}\n${p.dir}`.toLowerCase();
        return words.every((w) => text.includes(w));
    });
}
