// The sound effects ready to add, in the palette beside the picture effects (VeReach, 2026-12-20: hear what an effect
// does on a test sound, not only read its name): each voice changer (core/voice-presets.ts) and each sound effect's card
// (core/sound-presets.ts) is a card under the 效果 chip that plays one test sound as it is and with the effect
// (scripts/sound-previews.ts mixes them with the engine). Chosen, it goes on each sound clip it is for (an <Audio>, or a
// <Video> for its own sound), with the edits a clip's menu makes (add_voice_preset, add_sound_effect), so a person and
// an agent make the same sound; anything else is skipped and said so.
import { t as tr } from 'nsh/i18n';
import { SOUND_EFFECT_PRESETS } from '../../core/sound-presets.ts';
import { findElement } from '../../core/tsx-attr.ts';
import type { TsxEl } from '../../core/tsx-tree.ts';
import { VOICE_PRESETS } from '../../core/voice-presets.ts';
import { op } from '../api';
import { refresh } from '../store';
import { SOUND_PREVIEWS } from '../presets/sounds/index';
import { nodeIcon } from './node-look';
import type { Entry } from './palette-results';
import { tsxOpen } from './tsx-open';

/** A sound card's id, as its effect id carries it: `sound:voice-<id>` or `sound:effect-<Tag>`. */
export const isSoundEffect = (id: string) => id.startsWith('sound:');
/** Whether an element makes a sound an effect can go on. */
export const takesSound = (el: TsxEl) => el.tag === 'Audio' || el.tag === 'Video';

const said = (key: string) => tr(key as Parameters<typeof tr>[0]);

/** Every sound card: its preview's id, name, kind of card and the tag its icon is drawn from. */
function cards() {
  return [
    ...VOICE_PRESETS.map((p) => ({
      id: `voice-${p.id}`,
      name: said(`timeline.voice_${p.id}`),
      kind: tr('effects.sound_voice'),
      tag: p.effects.at(-1)!.effect,
    })),
    ...SOUND_EFFECT_PRESETS.map((p) => ({
      id: `effect-${p.effect}`,
      name: said(`timeline.effect_${p.effect}`),
      kind: tr('effects.sound_effect'),
      tag: p.effect,
    })),
  ];
}

/** The cards, while a composition in TSX is open in front. `where` says where Enter puts it. */
export function soundEffectEntries(where: string): Entry[] {
  if (!tsxOpen()) return [];
  return cards().map((c) => ({
    key: `effect:sound:${c.id}`,
    chip: 'effect' as const,
    title: c.name,
    detail: `${c.kind} · ${where}`,
    fields: [c.name, c.kind, c.tag, c.id],
    effect: `sound:${c.id}`,
    icon: nodeIcon({ tag: c.tag, attrs: {} }),
    ink: 'label-blue' as const,
    sound: { effect: SOUND_PREVIEWS[c.id]!, original: SOUND_PREVIEWS.original! },
  }));
}

/** The card's name, for the notice. */
export const soundName = (id: string) => cards().find((c) => `sound:${c.id}` === id)?.name ?? id;

function within(els: TsxEl[], id: string): TsxEl | null {
  for (const e of els) {
    if (e.id === id) return e;
    const inner = within(e.children, id);
    if (inner) return inner;
  }
  return null;
}

/** Puts the card's effect on each target that makes sound, one edit each; says which were added and which skipped. */
export async function applySound(id: string, targets: string[]): Promise<{ ok: number; skipped: string[] }> {
  const card = id.slice('sound:'.length);
  const path = tsxOpen()?.path;
  const composition = /^compositions\/(.+)\.tsx$/.exec(path ?? '')?.[1];
  const skipped: string[] = [];
  let ok = 0;
  for (const target of targets) {
    const tree = tsxOpen()?.tree;
    // inside the composition: a clip's id is often the composition's own too
    const el = within(tree?.root[0]?.children ?? [], target);
    if (!tree || !composition || !el || !takesSound(el)) {
      skipped.push(target);
      continue;
    }
    // by its path where its id is also another's (the composition's own, often), as its row names it
    const element = 'why' in findElement(tree, target) ? `${tree.root[0]!.id}/${target}` : target;
    const preset = SOUND_EFFECT_PRESETS.find((p) => `effect-${p.effect}` === card);
    try {
      if (preset) await op('add_sound_effect', { composition, element, effect: preset.effect, values: preset.values ?? {} });
      else await op('add_voice_preset', { composition, element, preset: card.slice('voice-'.length) });
      ok++;
    } catch {
      skipped.push(target);
    }
  }
  if (ok) await refresh();
  return { ok, skipped };
}
