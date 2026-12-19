// The effects ready to add, in the palette (VeReach, 2026-12-19: a quick add that searches many presets as the node
// search does, and the global search finding them too): each preset of core/effect-presets.ts is a card under the 效果
// chip, found by its name, what it does and its effect's kind. Enter adds it to the layers picked (the tab column, the
// timeline and the graph pick the same, tsx-picked.ts), or to the one layer whose wand opened the palette; a layer
// that cannot take a picture effect (a picture, a video, a layer with no Draw and Output) is skipped, and one notice
// says how many were added and which were not. Each add is the node search's (graph-search.tsx addKind): the effect
// goes at the end of the chain before Output; with one layer it is picked, so its values open where it is.
import { t as tr } from 'nsh/i18n';
import { EFFECT_PRESETS, presetFits } from '../../core/effect-presets.ts';
import { tell } from '../store';
import { scoped } from '../scope';
import { newId } from './graph-gesture';
import { KIND_WORDS } from './graph-search';
import { nodeIcon } from './node-look';
import type { Entry } from './palette-results';
import { tsxOpen, editTsx } from './tsx-open';
import { findLayer } from './tsx-pick';
import { pickTsx, tsxPick } from './tsx-picked';

/** A preset's words (studio/locales/effects.yml has one name and one hint per preset of core/effect-presets.ts). */
const said = (key: string) => tr(key as Parameters<typeof tr>[0]);

/** The layer whose wand opened the palette, which takes the effect over the pick; null when opened otherwise. */
export const effectFor = scoped<string | null>(null);

/** The layers an effect chosen now goes on: the wand's, else what is picked (a node or wire picks its layer). */
export function effectTargets(): string[] {
  if (effectFor()) return [effectFor()!];
  const p = tsxPick();
  return p.kind === 'none' ? [] : p.kind === 'layers' ? p.layers : [p.layer];
}

/** The presets as the palette's cards, while a composition in TSX is open in front (there is nothing to add them to
 * otherwise). */
export function effectEntries(): Entry[] {
  if (!tsxOpen()) return [];
  const to = effectTargets();
  const where = to.length ? tr('effects.to', { layers: to.join('、') }) : tr('effects.pick_first');
  return EFFECT_PRESETS.map((p) => {
    const name = said(`effects.${p.id}`);
    const hint = said(`effects.${p.id}_hint`);
    const kind = KIND_WORDS[p.tag]?.() ?? p.tag;
    return {
      key: `effect:${p.id}`,
      chip: 'effect' as const,
      title: name,
      detail: `${hint} · ${where}`,
      fields: [name, hint, kind, p.tag, p.id],
      effect: p.id,
      icon: nodeIcon({ tag: p.tag, attrs: p.attrs }),
      ink: 'label-green' as const,
    };
  });
}

/** Adds the preset to each target layer that can take it, one write each, and says in one notice what happened. */
export async function applyEffect(id: string): Promise<void> {
  const preset = EFFECT_PRESETS.find((p) => p.id === id);
  const targets = effectTargets();
  effectFor.set(null);
  if (!preset) return;
  const name = said(`effects.${id}`);
  if (!targets.length) return tell(tr('effects.nothing_picked', { name }));
  const skipped: string[] = [];
  let added: { layer: string; node: string } | null = null;
  let ok = 0;
  for (const target of targets) {
    // read again for each: the write before changed the file
    const layer = findLayer(tsxOpen()?.tree, target);
    if (!layer || !presetFits(layer, preset).ok) {
      skipped.push(target);
      continue;
    }
    const node = newId(
      preset.tag,
      layer.children.map((c) => c.id),
    );
    const written = await editTsx({ layer: target, edit: { edit: 'add', node: { id: node, tag: preset.tag, attrs: preset.attrs }, inputs: [] } });
    if (!written) skipped.push(target);
    else {
      ok++;
      added = { layer: target, node };
    }
  }
  if (targets.length === 1 && added) pickTsx({ kind: 'node', ...added });
  tell(
    skipped.length
      ? tr('effects.added_some', { ok: String(ok), no: String(skipped.length), skipped: skipped.join('、') })
      : tr('effects.added', { name, n: String(ok) }),
  );
}
