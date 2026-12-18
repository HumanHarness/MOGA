// Widths are measured at their natural size. Keep them when a control leaves the row,
// otherwise hiding it would immediately make it appear to fit again.
export type HeaderSize = { width: number; compact?: number; priority: number; pinned?: boolean };
export type HeaderMode = 'full' | 'compact' | 'more';

// The inner row excludes the panel padding. Each group owns its leading space-2;
// the tab strip has space-1 gaps and a tab is an 18 point icon with space-3 on each side.
const MORE = 32 + 4;
const TAB = 18 + 2 * 8;

export function fitHeader(room: number, title: number, tabs: number, groups: readonly HeaderSize[], alwaysMore = false) {
  const modes: HeaderMode[] = groups.map(() => 'full');
  const order = groups.map((_, i) => i).sort((a, b) => groups[a]!.priority - groups[b]!.priority || b - a);
  let used = title + groups.reduce((sum, g) => sum + g.width, 0) + (alwaysMore ? MORE : 0);
  const widths = groups.map((g) => g.width);
  for (const i of order) {
    if (used <= room) break;
    const small = groups[i]!.compact;
    if (small === undefined || small >= widths[i]!) continue;
    used -= widths[i]! - small;
    widths[i] = small;
    modes[i] = 'compact';
  }
  let more = alwaysMore;
  let compact = false;
  for (const i of order) {
    if (used <= room) break;
    if (!widths[i]) continue;
    if (groups[i]!.pinned && !compact) {
      compact = true;
      used -= Math.max(0, title - (tabs > 1 ? tabs * TAB + (tabs - 1) * 2 : 26));
      if (used <= room) break;
    }
    if (!more) used += MORE;
    more = true;
    used -= widths[i]!;
    modes[i] = 'more';
  }
  compact ||= used > room;
  const hideTabs = compact && tabs > 1 && tabs * TAB + (tabs - 1) * 2 + (more ? MORE : 0) > room;
  return { modes, compact, hideTabs, more: more || hideTabs };
}
