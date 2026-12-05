// Says when the Marketplace has a newer version of the project this window is on (one opened from a project package:
// the sample, a project from 发现项目), and opens that version beside it as a new project: this one, and every change
// made in it, is never overwritten (hub_outdated project, ops/hub.ts).
import { effect } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { op } from '../api';
import { info, switchProject, tell } from '../store';
import { here, type Win } from '../scope';
import { openProjectFromHub } from './imports';

type Outdated = { name: string; version: string; latest: string | null; project?: true; takenDown?: string };

// asked once per project while the app runs: a notice dismissed stays dismissed until the next launch
const asked = new Set<string>();

async function openNewer(w: Win, name: string, title: string) {
  const p = await w.run(() => openProjectFromHub({ name, title }));
  if (p) await w.run(() => switchProject(p.id));
}

/** Once the window's project is in, asks the Hub about it, quietly (offline, or a project from no package: nothing). */
export function offerNewerVersion() {
  effect(() => {
    const p = info();
    if (!p || asked.has(p.id)) return;
    asked.add(p.id);
    const w = here();
    void op<Outdated[]>('hub_outdated', { project: true }, w).then(
      (rows) => {
        const r = rows.find((x) => x.project && x.latest && !x.takenDown);
        if (!r?.latest || w.run(() => info()?.id) !== p.id) return;
        w.run(() => tell(tr('projects.newer', { version: r.latest! }), { label: tr('projects.open_newer'), run: () => void openNewer(w, r.name, p.name) }));
      },
      () => {},
    );
  });
}
