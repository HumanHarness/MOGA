// MOGA's sample project, which MOGA does not ship: the official project package on the Marketplace in the Studio's
// language (@moga/sample, @moga/sample-en: scripts/sample-package.ts), opened as a copy named as the sample is, where the
// onboarding tour runs (guide.tsx). A copy already on this computer, opened from it, opens again, the person's changes
// kept; offline, opening it says it needs the internet.
import { signal } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { rpc, type ProjectEntry } from '../api';
import { duration, info, switchProject, uiLocale, tellError } from '../store';
import { here } from '../scope';
import { openProjectFromHub } from './imports';
import { errorWords } from './error-words';

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** The sample project's name, in the language Studio shows; either name is the sample. */
export const sampleName = () => tr('guide.sample_name');
const SAMPLE_NAMES = new Set([
  'MOGA sample project',
  'MOGA 样例工程',
  'MOGA 樣例專案',
  'MOGA サンプルプロジェクト',
  'MOGA 샘플 프로젝트',
  'Proyecto de ejemplo de MOGA',
  'MOGA-Beispielprojekt',
  "Projet d'exemple MOGA",
  'Projeto de exemplo do MOGA',
]);
export const isSample = (name?: string) => !!name && SAMPLE_NAMES.has(name);
/** The official sample on the Marketplace, in the language Studio shows (zh and zh-Hant: the Chinese one). MOGA does
 * not ship it: scripts/sample-package.ts publishes both. */
export const OFFICIAL_SAMPLES = ['@moga/sample', '@moga/sample-en'];
export const officialSample = () => (uiLocale().startsWith('zh') ? OFFICIAL_SAMPLES[0] : OFFICIAL_SAMPLES[1]);
/** Whether a project named as the sample was opened from the Marketplace's sample. A copy MOGA made itself before the
 * sample moved there is not: it was made when MOGA shipped M3 Expressive's elements, so it has no components/ of its own
 * and MOGA, which ships none now, draws none of its loading indicators and shapes. It is left as it is, and the sample
 * comes from the Marketplace again. */
export const fromOfficialSample = (p: { from?: ProjectEntry['from'] }) => !!p.from && OFFICIAL_SAMPLES.includes(p.from.package);
/** Whether a project (the one a window is on, by info) is the sample: named as it is and opened from it. The tour runs
 * in it; in an older copy of it the start screen opens the sample instead. */
export const isOfficialSample = (p?: { name?: string; from?: ProjectEntry['from'] } | null) => !!p && isSample(p.name) && fromOfficialSample(p);
/** Opening the sample, so the buttons that open it wait. */
export const sampling = signal(false);
/** Opens (a copy of) the sample project in this window: a film, pictures, footage and music to try things on, and
 * nothing of the person's own is touched. A copy already on this computer, opened from the Marketplace's sample, opens
 * again, the person's changes kept; otherwise the official sample comes from the Marketplace, named as the sample is.
 * True once it is open and its film is in. */
export async function openSample(): Promise<boolean> {
  sampling.set(true);
  const w = here();
  try {
    const mine = (await rpc('list_projects', {})).find((p) => isSample(p.name) && fromOfficialSample(p) && !p.missing);
    const p = mine ?? (await openProjectFromHub({ name: officialSample(), title: sampleName() }, { as: sampleName(), offline: tr('guide.sample_offline') }));
    if (!p) return false;
    await w.run(() => switchProject(p.id));
    // a copy from before 1.0 is written as TSX first, some seconds of work
    for (let k = 0; k < 600 && !(info.of(w)()?.id === p.id && duration.of(w)()); k++) await wait(100);
    return true;
  } catch (e) {
    w.run(() => tellError(tr('guide.sample_failed', { why: errorWords(e) }), e));
    return false;
  } finally {
    sampling.set(false);
  }
}
