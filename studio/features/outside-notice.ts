// Says what a person has to know of files changed outside MOGA (ops/project-watch.ts trouble), once
// (features/outside-trouble.ts): files that do not parse, which the preview and sync leave out until they do, with their
// last whole version to go back to; and a lock git left behind, which makes each change late. A composition open in the
// tab in front says itself why it does not compile. The notice goes by itself when the files are whole again or the lock
// is gone.
import { t as tr } from 'nsh/i18n';
import type { OutsideTrouble } from '../../core/history.ts';
import { rpc } from '../api';
import { notice, tell, tellError, type Notice } from '../error-notice';
import { here, perScope } from '../scope';
import { activeTab, loadVersions, refresh, reviseProject } from '../store';
import { errorWords } from './error-words';
import { closed, goneBack, heard, nothingSaid, showing, type Broken, type Said } from './outside-trouble';

const kept = perScope(() => ({ said: nothingSaid as Said, shown: null as { text: string; action: boolean; notice: Notice | null } | null }));

/** Shows the notice as it now is. One that says the same stays as it is. */
function show(said: Said) {
  const k = kept();
  k.said = said;
  const on = k.shown && notice() === k.shown.notice ? k.shown : null;
  const what = showing(said);
  if (!what) {
    if (on) notice.set(null);
    k.shown = null;
    return;
  }
  const { files } = said;
  const file = files[0]?.file;
  const text =
    what === 'lock' ? tr('sync.git_lock') : files.length > 1 ? tr('sync.outside_broken_more', { file, n: files.length }) : tr('sync.outside_broken', { file });
  const action = what === 'files' && files.some((b) => b.back);
  if (on?.text === text && on.action === action) return;
  tell(text, action ? { label: tr('history.revert_short'), run: goBack } : undefined, () => show(closed(kept().said)));
  k.shown = { text, action, notice: notice() };
}

/** The files spoken of go back to their last whole versions. */
function goBack() {
  const w = here();
  const { said } = kept();
  void takeBack(
    said.files.filter((b) => b.back),
    w,
  );
  show(goneBack(said));
}
async function takeBack(files: Broken[], w: ReturnType<typeof here>) {
  try {
    await rpc('restore_whole', { files: files.map((b) => b.file) }, w);
    await w.run(() => {
      reviseProject();
      return Promise.all([refresh(), loadVersions()]);
    });
  } catch (e) {
    w.run(() => tellError(errorWords(e), e));
  }
}

export function outsideHeard(now: OutsideTrouble) {
  const tab = activeTab();
  show(heard(kept().said, now, tab?.kind === 'tsx' ? tab.name : undefined));
}
