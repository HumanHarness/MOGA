// Which page shows the preview: the DOM stage (runtime/stage.html) or MOGA's own engine (runtime/engine-stage.html,
// docs/decisions/gpu-engine.md, "The Studio's preview through the engine"), a beta turned on in Settings.
import { untracked } from 'nsh';
import { note } from '../log';
import { scoped, scopedComputed } from '../scope';
import { asset, composition, reference } from '../store';
import { enginePreview } from './preview-quality';
import { handsDoc } from './stage-asks';

/** The composition whose engine page refused it, and why: it is shown on the DOM stage until another opens. */
export const engineRefused = scoped<{ composition: string; reason: string } | null>(null);

/** The engine page when its beta is on and a composition is open that the page can fetch itself (not on the web or in
 * the phone app, where the app hands the stage its document), unless the engine refused it; the DOM stage otherwise. */
export const stagePage = scopedComputed(() =>
  enginePreview() && !handsDoc() && !!composition() && !reference() && !asset() && engineRefused()?.composition !== composition() ? 'engine-stage' : 'stage',
);

/** A load's `error` from the engine page (no WebGPU in the web view, something the converter cannot draw exactly) is
 * no failure: the composition goes back to the DOM stage, whose page is fetched again. False for the DOM stage's own. */
export function refusedByEngine(reason: string): boolean {
  const open = untracked(composition);
  if (untracked(stagePage) !== 'engine-stage' || !open) return false;
  note('warn', 'stage.engine-refused', { data: { reason } });
  engineRefused.set({ composition: open, reason });
  return true;
}
