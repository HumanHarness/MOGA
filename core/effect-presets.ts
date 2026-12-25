// Picture effects ready to add, by what they look like (VeReach, 2026-12-19: a quick add with many presets, searched by
// words, as an editor's effects browser): each is one of the engine's effects on a layer's picture (Blur, Glow, Shadow,
// Grade; nodes.md, node catalogue) with its values set, written at the end of the layer's chain before Output by the
// core (node-edits.ts addNode), as the node search adds one. Their words are the Studio's (studio/locales/effects.yml);
// here are only the node and the values, so what an agent and a person add is the same node. Pure.
import { addNode } from './node-edits.ts';
import type { TsxEl, TsxTree } from './tsx-tree.ts';

/** One preset: its id (the words' key), the effect it adds and the values it writes. */
export type EffectPreset = { id: string; tag: 'Blur' | 'Glow' | 'Shadow' | 'Grade'; attrs: Record<string, string> };

const p = (id: string, tag: EffectPreset['tag'], attrs: Record<string, number | string>): EffectPreset => ({
  id,
  tag,
  attrs: Object.fromEntries(Object.entries(attrs).map(([k, v]) => [k, typeof v === 'number' ? `{${v}}` : `"${v}"`])),
});

/** Every preset, in the order listed: blurs, glows, shadows, then looks of colour and light. */
export const EFFECT_PRESETS: readonly EffectPreset[] = [
  p('blur-soft', 'Blur', { radius: 4 }),
  p('blur', 'Blur', { radius: 8 }),
  p('blur-strong', 'Blur', { radius: 24 }),
  p('glow-soft', 'Glow', { radius: 10, opacity: 0.45 }),
  p('glow', 'Glow', { radius: 16, opacity: 0.6 }),
  p('glow-neon', 'Glow', { radius: 18, opacity: 0.9, color: '#00e5ff' }),
  p('glow-gold', 'Glow', { radius: 20, opacity: 0.75, color: '#f5a524' }),
  p('glow-pink', 'Glow', { radius: 18, opacity: 0.8, color: '#ff4fa3' }),
  p('shadow-lift', 'Shadow', { blur: 8, y: 4, opacity: 0.25 }),
  p('shadow', 'Shadow', { blur: 16, y: 8, opacity: 0.4 }),
  p('shadow-long', 'Shadow', { blur: 30, y: 24, opacity: 0.5 }),
  p('shadow-hard', 'Shadow', { blur: 0, y: 6, opacity: 0.6 }),
  p('shadow-glow', 'Shadow', { blur: 24, y: 0, opacity: 0.7, color: '#7c4dff' }),
  p('grade-mono', 'Grade', { saturation: 0 }),
  p('grade-faded', 'Grade', { saturation: 0.6, contrast: -0.15 }),
  p('grade-vivid', 'Grade', { saturation: 1.4, contrast: 0.1 }),
  p('grade-punch', 'Grade', { contrast: 0.3 }),
  p('grade-soft', 'Grade', { contrast: -0.2 }),
  p('grade-warm', 'Grade', { temperature: 1 }),
  p('grade-cool', 'Grade', { temperature: -1 }),
  p('grade-bright', 'Grade', { exposure: 0.5 }),
  p('grade-dark', 'Grade', { exposure: -0.5 }),
  p('grade-retro', 'Grade', { saturation: 0.7, contrast: -0.1, temperature: 0.25, tint: 0.05 }),
  p('grade-film', 'Grade', { saturation: 0.85, contrast: 0.15, temperature: 0.1 }),
];

/** Whether a preset's effect can go on this layer of the tree as it is now, and why not when it cannot (a picture or a video, which
 * has no chain from Draw to Output, refuses the core's write). */
export function presetFits(layer: TsxEl, preset: EffectPreset, tree?: TsxTree): { ok: true } | { ok: false; why: string } {
  const w = addNode(layer, { id: `${preset.id}-check`, tag: preset.tag, attrs: preset.attrs }, [], tree);
  return w.ok ? { ok: true } : { ok: false, why: w.why };
}
