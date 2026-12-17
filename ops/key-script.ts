import { createHash } from 'node:crypto';
import { stopsOf } from '../core/tsx-values.ts';
import type { TsxTree } from '../core/tsx-tree.ts';

export const units = { x: 'px', y: 'px', rotate: 'deg', scale: 'ratio', scaleX: 'ratio', scaleY: 'ratio', opacity: 'ratio' };
export type Attr = keyof typeof units;
export type Script = {
  version: 1;
  id: string;
  element: string;
  from: number;
  to: number;
  params: Record<string, number>;
  outputs: Partial<Record<Attr, { expr: string; tolerance: number }>>;
  lastApplied?: { input: string; target: string; outputs: Record<string, { base: number; digest: string }> };
};
export type Job = {
  tree: TsxTree;
  entry: string;
  files: Record<string, string>;
  scripts: Script[];
  script: Script;
  fps: number;
  start: number;
  frames: number;
  from: number;
  to: number;
  input: string;
  target: string;
  base: Record<string, number>;
};
export type Report = { attr: Attr; unit: string; sampled: number; fitted: number; maxError: number; worstFrame: number; maxChange: number; fallback: boolean };
export type Candidate = { text: string; targets: Report[] };

export const digest = (x: unknown) => createHash('sha256').update(JSON.stringify(x)).digest('hex');
export const keysDigest = (src: string) => digest(stopsOf(src)?.map(({ at, value, ease }) => [at, value, ease ?? 'linear']) ?? null);
