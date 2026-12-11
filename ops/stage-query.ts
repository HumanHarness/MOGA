import type { Target } from './project.ts';

export type StagePreview = { motion: string; previewScale: number; group?: string };

/** The document and preview settings a stage should paint. Exports use the stage defaults. */
export function stageQuery(target: Target, theme?: string, preview?: StagePreview) {
  const q = new URLSearchParams(target.asset !== undefined ? { asset: target.asset } : { composition: target.composition });
  if (target.lang) q.set('lang', target.lang);
  if (theme) q.set('theme', theme);
  if (preview?.group) q.set('group', preview.group);
  if (preview && preview.motion !== 'full') q.set('motion', preview.motion);
  if (preview && preview.previewScale !== 1) q.set('previewScale', String(preview.previewScale));
  return q;
}
