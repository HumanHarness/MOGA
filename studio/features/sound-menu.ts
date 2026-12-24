// A sound's effects from the Studio, without a mixer panel or a wire (docs/decisions/media.md#sound-effects): a clip's
// right-click menu puts any effect, or a voice changer by name, inside its <Audio> or <Video> in one edit (one undo,
// add_sound_effect and add_voice_preset, which agents use too); the clip's rows in the tab column then show every value
// each effect turns, tuned and keyframed as any property is (tsx-nodes.tsx), and an effect's own menu takes it away.
import { signal, untracked } from 'nsh';
import { t as tr } from 'nsh/i18n';
import type { SoundEffectKind } from '../../core/sound-effect.ts';
import { VOICE_PRESETS } from '../../core/voice-presets.ts';
import { op } from '../api';
import { here, perScope } from '../scope';
import { refresh, tell } from '../store';
import type { MenuEntries } from '../ui/menu';
import { errorWords } from './error-words';
import { nodeIcon } from './node-look';
import { writeOnRows } from './own-writes';

/** The effects a sound may hold, as the engine's table has them: asked once per window, the first time a clip's rows or
 * menu need them; null until then. */
const table = perScope(() => ({ kinds: signal<SoundEffectKind[] | null>(null), asked: false }));
export function soundKinds(w = here()): SoundEffectKind[] | null {
  const t = table(w);
  if (!t.asked) {
    t.asked = true;
    void op<{ effects: SoundEffectKind[] }>('list_sound_effects', {}, w).then(
      (r) => t.kinds.set(r.effects),
      () => (t.asked = false),
    );
  }
  return t.kinds();
}

/** Whether an element is one of a sound's effects, by its tag. */
export const isSoundEffect = (tag: string, kinds: SoundEffectKind[] | null) => !!kinds?.some((k) => k.tag === tag);

/** One edit of the composition's file, then everything that shows it read again. */
function write(name: string, input: object, w = here()) {
  void op(name, input, w).then(
    () => w.run(refresh),
    (e: unknown) => w.run(() => tell(errorWords(e))),
  );
}

/** What a clip that makes sound adds to its menu: any effect, or a voice changer by name. */
export function soundEntries(composition: string, element: string, w = here()): MenuEntries {
  const kinds = untracked(() => soundKinds(w)) ?? [];
  // named in tests by its own id, as its row is
  const id = element.split('/').at(-1)!;
  return [
    {
      label: tr('timeline.clip_voice'),
      icon: 'megaphone',
      testID: `menu-voice-${id}`,
      submenu: VOICE_PRESETS.map((p) => ({
        label: tr(`timeline.voice_${p.id}` as 'timeline.clip_voice'),
        icon: nodeIcon({ tag: p.effects.at(-1)!.effect, attrs: {} }),
        testID: `menu-voice-${id}-${p.id}`,
        onSelect: () => write('add_voice_preset', { composition, element, preset: p.id }, w),
      })),
    },
    {
      label: tr('timeline.clip_effects'),
      icon: 'wand-sparkles',
      testID: `menu-effects-${id}`,
      disabled: !kinds.length,
      submenu: kinds.map((k) => ({
        label: tr(`timeline.effect_${k.tag}` as 'timeline.clip_voice'),
        icon: nodeIcon({ tag: k.tag, attrs: {} }),
        testID: `menu-effect-${id}-${k.tag}`,
        onSelect: () => write('add_sound_effect', { composition, element, effect: k.tag }, w),
      })),
    },
  ];
}

/** An effect's own menu: taken away, the sound as it was before it. */
export function effectEntries(composition: string, effect: string, w = here()): MenuEntries {
  return [
    {
      label: tr('timeline.effect_remove'),
      icon: 'trash',
      destructive: true,
      testID: `menu-effect-remove-${effect.split('/').at(-1)!}`,
      onSelect: () =>
        // in line with this window's other edits, which name it as their own: a split right after is not refused
        void writeOnRows('delete_elements', { composition, elements: [effect] }, w).then(
          () => w.run(refresh),
          (e: unknown) => w.run(() => tell(errorWords(e))),
        ),
    },
  ];
}
