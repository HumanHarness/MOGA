// Which page shows the preview: the DOM stage (runtime/stage.html) or MOGA's own engine (runtime/engine-stage.html,
// docs/decisions/gpu-engine.md, "The Studio's preview through the engine"), a beta turned on in Settings. A composition
// in TSX is always shown by the engine, which reads the file as written (/api/engine-source?tsx=).
import { untracked } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { note } from '../log';
import { scoped, scopedComputed } from '../scope';
import { activeTab, asset, composition, previewRevision, reference, tell, tsxOpen } from '../store';
import { enginePreview, nativePreview, supportsNativePreview } from './preview-quality';
import { handsDoc } from './stage-asks';

/** The file of the composition in TSX in front (studio/features/tsx-open.ts), which the preview loads; null otherwise. */
export const tsxShown = scopedComputed(() => (activeTab()?.kind === 'tsx' ? (tsxOpen()?.path ?? null) : null));
/** What the preview loads again on: the project's revision, and the TSX file's own, which goes up once it is written. */
export const loadRevision = scopedComputed(() => {
  const o = activeTab()?.kind === 'tsx' ? tsxOpen() : null;
  return `${previewRevision()}|${o ? `${o.path}@${o.revision}` : ''}`;
});

/** What a load names, past a reference: the composition, the asset, or the composition in TSX in front. */
export const loadWhat = (): Record<string, string> | null =>
  composition() ? { composition: composition()! } : asset() ? { asset: asset()! } : tsxShown() ? { tsx: tsxShown()! } : null;

/** The composition whose engine page refused it, and why: it is shown on the DOM stage until another opens. */
export const engineRefused = scoped<{ composition: string; reason: string } | null>(null);

/** The engine page when its beta is on and a composition is open that the page can fetch itself (not on the web or in
 * the phone app, where the app hands the stage its document), unless the engine refused it; the DOM stage otherwise. */
export const stagePage = scopedComputed(() =>
  (!handsDoc() && !!tsxShown()) ||
  // a reference video drawn natively, frame by frame, as a composition of its own (ops/engine-preview.ts referencePreview)
  (supportsNativePreview && nativePreview() && enginePreview() && !handsDoc() && !!reference()) ||
  (enginePreview() && !handsDoc() && !!composition() && !reference() && !asset() && engineRefused()?.composition !== composition())
    ? 'engine-stage'
    : 'stage',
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

/** The engine page's `unplayable`: a clip its browser cannot decode (HEVC where the system has no decoder), or an
 * `<Html>` page where it has no HTML-in-Canvas (`html`, web.md section 7a), is drawn without it, so the user is told
 * which and where it plays. False for any other message. */
export function unplayable(m: { type?: string; src?: string; message?: string; html?: boolean; failed?: boolean }): boolean {
  if (m.type !== 'unplayable') return false;
  note('warn', 'stage.unplayable', { data: { src: m.src ?? null, message: m.message ?? null, html: !!m.html, failed: !!m.failed } });
  // an <Html> page that could not be drawn here, or the page server that draws them (#1548): what went wrong, said
  const text = m.failed
    ? tr('preview.html_failed', { error: m.message ?? '' })
    : m.html
      ? tr('preview.no_html')
      : tr('preview.unplayable', { file: (m.src ?? '').split('/').pop() ?? '' });
  tell(text, undefined, true);
  return true;
}

/** Whether the preview is the engine drawn natively (#1499, native-stage.tsx) rather than a stage page in a web view. */
export const nativeStageShown = () => supportsNativePreview && nativePreview() && stagePage() === 'engine-stage';
