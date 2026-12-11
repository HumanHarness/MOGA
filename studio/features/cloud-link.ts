// A cloud project's address (docs/decisions/hub.md#project-links): app.trymoga.app/?project=<its id>. Opened in a
// browser, the web version signs the person in if they are not, then opens it: their own copy on this computer when
// they have one, else the project from the cloud (cloud_open). The Hub decides who may: its owner, and the members of
// the organization whose space keeps it (hub/who.ts may); anyone else is told there is no such project, so the
// address can go to a teammate or to one's own other computer, and is no use to anybody else.
import { rpc, op, WEB, type ProjectEntry } from '../api';
import { here } from '../scope';
// where the web version lives: links point there from the desktop app too, so they open on any computer
import { WEB_APP } from '../../core/place-link.ts';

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
  if (dir) return rpc('open_project', { dir });
  return op<ProjectEntry>('cloud_open', { id, later: true });
}

type Back = { state: string; verifier: string; back: string };
const SIGNING_IN = 'moga.signing-in';

/** Signs this browser in by sending the page to the sign-in page (hub_sign_in redirect_uri), which brings it back to
 * this origin with ?code and ?state; finishSignIn then puts the address back as it was (back: a cloud project's), so
 * the link opens the project once the person signed in. The verifier waits in this browser's storage meanwhile. */
export async function signInAway(page: Page & { location: { assign(u: string): void } }, save: (k: string, v: string) => Promise<unknown>) {
  const back = page.location.href;
  const state = crypto.randomUUID();
  const r = await rpc('hub_sign_in', { redirect_uri: new URL('/', back).href, state }, here());
  await save(SIGNING_IN, JSON.stringify({ state, verifier: r.code_verifier, back } satisfies Back));
  page.location.assign(r.url);
}

/** The page back from the sign-in page (?code and ?state, the state signInAway kept): signs in with the code, and the
 * address it left from (null: not back from signing in). Throws when the code does not sign in. */
export async function finishSignIn(
  href: string,
  read: (k: string) => Promise<string | null>,
  drop: (k: string) => Promise<unknown>,
): Promise<{ back: string } | null> {
  const w = here();
  const u = new URL(href);
  const code = u.searchParams.get('code');
  const state = u.searchParams.get('state');
  if (!code || !state) return null;
  const kept = await read(SIGNING_IN).catch(() => null);
  const b = kept ? (JSON.parse(kept) as Back) : null;
  if (!b || b.state !== state) return null;
  await drop(SIGNING_IN);
  await rpc('hub_sign_in_check', { code, code_verifier: b.verifier }, w);
  return { back: b.back };
}
