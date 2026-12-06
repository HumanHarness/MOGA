// A cloud project's address (docs/decisions/hub.md#project-links): app.trymoga.app/?project=<its id>. Opened in a
// browser, the web version signs the person in if they are not, then opens it: their own copy on this computer when
// they have one, else the project from the cloud (cloud_open). The Hub decides who may: its owner, and the members of
// the organization whose space keeps it (hub/who.ts may); anyone else is told there is no such project, so the
// address can go to a teammate or to one's own other computer, and is no use to anybody else.
import { op, WEB, type ProjectEntry } from '../api';

/** Where the web version lives: links point there from the desktop app too, so they open on any computer. */
export const WEB_APP = 'https://app.trymoga.app/';
const PROJECT_ID = /^pj[a-z2-7]{20}$/;
type Page = { location: { href: string } };

/** The address that opens cloud project `id`: this page's own origin on the web (a local or preview build links to
 * itself), the web version's from the desktop app. */
export function cloudLink(id: string, here = WEB ? ((globalThis as unknown as { top?: Page }).top?.location.href ?? WEB_APP) : WEB_APP): string {
  const u = new URL('/', here);
  u.searchParams.set('project', id);
  return u.href;
}

/** The cloud project an address names (?project=), or null. */
export function linkedCloud(href: string): string | null {
  const id = new URL(href).searchParams.get('project');
  return id && PROJECT_ID.test(id) ? id : null;
}

/** Opens cloud project id: the copy on this computer bound to it when there is one (cloud_projects says where), else
 * a new folder from the cloud. */
export async function openCloud(id: string): Promise<ProjectEntry> {
  const mine = await op<{ projects: { id: string; dir?: string }[] }>('cloud_projects', { space: 'all' }).catch(() => null);
  const dir = mine?.projects.find((p) => p.id === id)?.dir;
  if (dir) return op<ProjectEntry>('open_project', { dir });
  return op<ProjectEntry>('cloud_open', { id });
}
