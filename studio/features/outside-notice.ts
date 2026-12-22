// Says what a person has to know of files changed outside MOGA (ops/project-watch.ts trouble), once: a file that does not
// parse, which the preview and sync leave out until it does, with the change to take back; and a lock git left behind,
// which makes each change late. A composition open in the tab in front says itself why it does not compile. The notice
// goes by itself when the file is whole again or the lock is gone.
import { t as tr } from 'nsh/i18n';
import type { OutsideTrouble } from '../../core/history.ts';
import { rpc } from '../api';
import { notice, tell, tellError, type Notice } from '../error-notice';
import { here, perScope } from '../scope';
import { activeTab, loadVersions, refresh, reviseProject } from '../store';
import { errorWords } from './error-words';

type Broken = OutsideTrouble['broken'][number];
const key = (b: Broken) => `${b.file}:${b.hash}`;
const kept = perScope(() => ({ said: new Set<string>(), lock: false, shown: null as { what: string; notice: Notice | null } | null }));

/** Shows the notice about `what` until it is pressed, closed or replaced, or what it says is over (`clear`). */
function say(what: string, text: string, action?: Notice['action']) {
  tell(text, action, 'close');
  kept().shown = { what, notice: notice() };
}
function clear(still: (what: string) => boolean) {
  const { shown } = kept();
  if (!shown || still(shown.what)) return;
  if (notice() === shown.notice) notice.set(null);
  kept().shown = null;
}

/** Takes back the changes that left these files as they are. */
async function takeBack(files: Broken[]) {
  const w = here();
  try {
    const list = await rpc('history', { limit: 200 }, w);
    const made = list.filter((c) => c.changes.some((x) => files.some((b) => b.file === x.path && b.hash === x.after)));
    for (const c of made) await rpc('revert', { commit: c.id }, w);
    await w.run(() => {
      reviseProject();
      return Promise.all([refresh(), loadVersions()]);
    });
  } catch (e) {
    w.run(() => tellError(errorWords(e), e));
  }
}

export function outsideHeard({ broken, gitLock }: OutsideTrouble) {
  const k = kept();
  clear((what) => (what === 'lock' ? gitLock : broken.some((b) => key(b) === what)));
  if (gitLock && !k.lock) say('lock', tr('sync.git_lock'));
  k.lock = gitLock;
  const front = activeTab()?.kind === 'tsx' ? activeTab()!.name : null;
  const told = broken.filter((b) => !k.said.has(key(b)) && b.file !== front);
  for (const b of broken) k.said.add(key(b));
  if (!told.length) return;
  const { file } = told[0]!;
  const text = told.length > 1 ? tr('sync.outside_broken_more', { file, n: told.length }) : tr('sync.outside_broken', { file });
  say(key(told[0]!), text, { label: tr('history.revert_short'), run: () => void takeBack(told) });
}
