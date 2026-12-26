// Taste rules (DP3): what a person settled on, written in TASTE.md, with the good and bad cases each came from. They
// are kept and shown; no check applies them to a film until checks are designed again (issue #2847).
import type { Note, TasteRule } from './types.ts';

/** Where a value breaks a rule, or null. */
function breaks(rule: TasteRule, v: number | string): string | null {
  if (typeof v === 'number') {
    if (rule.max !== undefined && v > rule.max) return `${rule.feature} is ${v}, above ${rule.max}`;
    if (rule.min !== undefined && v < rule.min) return `${rule.feature} is ${v}, below ${rule.min}`;
  } else {
    if (rule.not?.includes(v)) return `${rule.feature} is ${v}`;
    if (rule.only && !rule.only.includes(v)) return `${rule.feature} is ${v}, not one of ${rule.only.join(', ')}`;
  }
  return null;
}

/** A good or bad note, and the kind of element it is on. */
export type Case = { id: string; verdict: 'good' | 'bad'; text: string; layerType?: string };

/** The cases in a composition: its notes with a verdict, each with what its element is. */
export function casesOf(composition: string, notes: Note[], now: { element(id: string): { kind?: string } | undefined }): Case[] {
  return notes.flatMap((n): Case[] => {
    if (!n.verdict) return [];
    const kind = n.layer ? now.element(n.layer)?.kind : undefined;
    return [{ id: `${composition}#${n.id}`, verdict: n.verdict, text: n.text, ...(kind ? { layerType: kind } : {}) }];
  });
}

/** Does a rule still say what its cases said? Each bad value must break it, no good value may. */
export function regressions(rule: TasteRule): string[] {
  return (rule.cases || []).flatMap((k) => {
    const hit = breaks(rule, k.value) !== null;
    if (k.verdict === 'bad' && !hit) return [`bad case ${k.id} (${rule.feature} ${k.value}) no longer breaks it`];
    if (k.verdict === 'good' && hit) return [`good case ${k.id} (${rule.feature} ${k.value}) now breaks it`];
    return [];
  });
}
