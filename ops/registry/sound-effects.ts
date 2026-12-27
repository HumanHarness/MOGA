// A sound's own effects (docs/decisions/media.md#sound-effects): list_sound_effects says which effects a sound may
// hold and every value each takes (name, range, unit, default, whether it keys), as a plugin host reads a plugin's
// parameters; add_sound_effect puts one inside an <Audio> or a <Video>, after the ones it holds (they run in order).
// Its values are then changed and keyframed as any node's are (set_param, edit_elements keyframes), and it is taken
// away with delete_elements. Part of the operation registry (DP6).
import { editTree } from '../../core/tsx-edits.ts';
import { findElement } from '../../core/tsx-attr.ts';
import { freeId, unwiredEnd, type TsxEl, type TsxTree } from '../../core/tsx-tree.ts';
import { VOICE_PRESETS, type VoicePreset } from '../../core/voice-presets.ts';
import { coded, refused } from '../../core/error-code.ts';
import type { Context } from '../context.ts';
import type { Operation } from '../operation.ts';
import { soundEffectKinds, type SoundEffectKind } from '../tsx-compile.ts';
import { readTsx, writeTsxTree } from '../tsx-nodes.ts';
import { attrSource, ok } from './tsx-elements.ts';
import { tsxOf } from './tsx-read.ts';
import { checked } from './tsx-run.ts';
import { S } from './inputs.ts';

/** The tags a sound may hold, as `list_sound_effects` names them. */
const TAGS = [
  'Denoise',
  'HighPass',
  'LowPass',
  'Eq',
  'Compressor',
  'Gate',
  'DeEsser',
  'DeHum',
  'Limiter',
  'Reverb',
  'PitchShift',
  'RingModulator',
  'Echo',
  'Distortion',
];

const ids = (els: TsxEl[]): string[] => els.flatMap((e) => [e.id, ...ids(e.children)]);

/** The TSX file a composition is written in: sound effects are nodes of a TSX <Audio> or <Video>. */
function soundFile(ctx: Context, composition: string): string {
  const rel = tsxOf(ctx, { composition });
  if (!rel) throw new Error(`${composition} is not a TSX composition: sound effects are nodes of a TSX <Audio> or <Video>`);
  return rel;
}

type Put = { effect: string; values?: Record<string, number>; choice?: string; at?: number; id?: string };

/** The tree with these effects put in the sound `element`, in order, after the ones it holds (or from `at`); a
 * Denoise always first, as it is worked out on the whole file before the others run. Refused, the tree as it was, on
 * a value the effect does not take or a choice it does not have. */
function putEffects(tree: TsxTree, element: string, kinds: SoundEffectKind[], puts: Put[]) {
  const found = findElement(tree, element);
  if ('why' in found) throw refused(found);
  if (found.el.tag !== 'Audio' && found.el.tag !== 'Video')
    throw coded('timeline/wrong_kind', { id: element }, `${element} is a <${found.el.tag}>: an effect goes in an <Audio> or a <Video>`);
  const taken = new Set(ids(tree.root));
  let at = puts[0]?.at;
  const effects: { id: string; tag: string; attrs: Record<string, string> }[] = [];
  for (const i of puts) {
    const kind = kinds.find((k) => k.tag === i.effect)!;
    for (const name of Object.keys(i.values ?? {}))
      if (!kind.params.some((p) => p.id === name)) throw new Error(`<${kind.tag}> takes ${kind.params.map((p) => p.id).join(', ')}; not ${name}`);
    if (i.choice && !kind.choice) throw new Error(`<${kind.tag}> takes no choice: only <Eq> (shape) and <Denoise> (model) do`);
    if (i.choice && !kind.choice!.values.includes(i.choice))
      throw new Error(`<${kind.tag}> ${kind.choice!.id} is one of ${kind.choice!.values.join(', ')}; not ${i.choice}`);
    if (i.id && taken.has(i.id)) throw coded('element/taken', { id: i.id }, `there is already an element "${i.id}"`);
    const id =
      i.id ??
      freeId(
        kind.tag.replace(/^./, (c) => c.toLowerCase()),
        taken,
      );
    taken.add(id);
    const attrs: Record<string, string> = {};
    if (i.choice) attrs[kind.choice!.id] = `"${i.choice}"`;
    for (const [k, v] of Object.entries(i.values ?? {})) attrs[k] = attrSource(v);
    const parent = found.path.join('/');
    const n = unwiredEnd((findElement(tree, parent) as { el: TsxEl }).el);
    const place = kind.tag === 'Denoise' ? 0 : Math.min(at ?? n, n);
    tree = ok(editTree(tree, { edit: 'add', parent, element: { tag: kind.tag, id, attrs }, at: place }));
    if (at !== undefined && kind.tag !== 'Denoise') at = place + 1;
    effects.push({ id, tag: kind.tag, attrs });
  }
  return { tree, element: found.el.id, effects };
}

/** A preset as an agent reads it: `telephone: HighPass frequency 400, slope 24 + LowPass …`. */
const recipe = (p: VoicePreset) =>
  `${p.id}: ${p.effects
    .map((e) =>
      [
        e.effect,
        Object.entries(e.values ?? {})
          .map(([k, v]) => `${k} ${v}`)
          .join(', '),
      ]
        .join(' ')
        .trim(),
    )
    .join(' + ')}`;

export const SOUND_EFFECT_OPERATIONS: Operation[] = [
  {
    name: 'list_sound_effects',
    fr: 'FR1',
    idempotent: true,
    description:
      "The effects a sound may hold (inside an <Audio>, or a <Video> for its own sound), each with every value it takes: id, label, type, minValue, maxValue, defaultValue, units (the fields of a Web Audio Modules parameter descriptor) and keys (whether it keyframes). They run in the order written, on the sound's samples before its volume and fades, the same in the Studio's preview and in a render: HighPass and LowPass (Butterworth, slope 12 to 48 dB/oct), Eq (one band: peak, lowShelf, highShelf or notch; several for more bands), Compressor, Gate, DeEsser, DeHum (mains hum and its harmonics), Limiter (true peak, 3 ms look-ahead) and Reverb (a room: mix, size, damping, width, pre-delay). To change how a voice sounds: PitchShift (semitones up or down, its speed kept: a chipmunk or a giant), RingModulator (a robot), Echo (repeats: time, feedback, mix) and Distortion (drive). Denoise takes a voice's noise out with a speech model (model deepFilterNet3, the default, fetched the first time it is used, about 8 MB; or rnnoise, built in and lighter), worked out once for the whole file and kept, so it comes first in a sound; reduce limits how many dB anything is lowered.",
    input: { type: 'object', properties: {} },
    run: async () => ({ effects: await soundEffectKinds() }),
  },
  {
    name: 'add_sound_effect',
    fr: 'FR1',
    mutates: true,
    description:
      "Put an effect on a sound: a node inside its <Audio> (or a <Video>, for its own sound), after the effects it already has, or at `at` among them (0 first): they run in that order. effect is its tag (list_sound_effects lists them and every value each takes); values sets numbers by name, each in its range (left out: its default); choice sets the value that is a name (an Eq band's shape, a Denoise's model). A Denoise always goes first. Change or keyframe a value afterwards with set_param on the effect's id; take it away with delete_elements. A typical voice: HighPass 80 Hz, Gate, DeEsser, Compressor (threshold −18, ratio 3), Eq highShelf +2 dB at 8 kHz. A funny line in a talking-head video: PitchShift +7 (chipmunk) or −7 (giant); RingModulator 50 Hz (robot); HighPass 400 + LowPass 3200 (slope 24) + Distortion drive 8 (telephone); HighPass 600 + LowPass 4000 + Distortion drive 20 (megaphone); Echo 350 ms, feedback 45 (a hall). Put it on just that line: split the sound there first (split_element), so the rest stays as it was.",
    input: {
      type: 'object',
      required: ['composition', 'element', 'effect'],
      properties: {
        composition: S.composition,
        element: { type: 'string', minLength: 1, description: 'The <Audio> or <Video> whose sound it changes, by id or path' },
        effect: { enum: TAGS },
        values: { type: 'object', additionalProperties: { type: 'number' } },
        choice: {
          type: 'string',
          minLength: 1,
          description: "An Eq's shape (peak, lowShelf, highShelf, notch) or a Denoise's model (deepFilterNet3, rnnoise)",
        },
        at: { type: 'integer', minimum: 0 },
        id: { type: 'string', minLength: 1 },
      },
    },
    positional: ['composition', 'element', 'effect'],
    run: async (ctx, i) => {
      const rel = soundFile(ctx, i.composition);
      const kinds = await soundEffectKinds();
      return checked(ctx, rel, () => {
        const { tree, element, effects } = putEffects(readTsx(ctx.project.dir, rel).tree, i.element, kinds, [i as Put]);
        return { ...writeTsxTree(ctx.project.dir, rel, tree), composition: i.composition, element, effect: effects[0]! };
      });
    },
  },
  {
    name: 'add_voice_preset',
    fr: 'FR1',
    mutates: true,
    description: `Change how a sound's voice sounds by name, in one edit (one undo): the effects that make it put inside its <Audio> or <Video>, after the ones it holds, each then tuned and keyframed as any effect is (set_param on its id). ${VOICE_PRESETS.map(recipe).join('; ')}. Put it on just one line: split the sound there first (split_element).`,
    input: {
      type: 'object',
      required: ['composition', 'element', 'preset'],
      properties: {
        composition: S.composition,
        element: { type: 'string', minLength: 1, description: 'The <Audio> or <Video> whose sound it changes, by id or path' },
        preset: { enum: VOICE_PRESETS.map((p) => p.id) },
      },
    },
    positional: ['composition', 'element', 'preset'],
    run: async (ctx, i) => {
      const rel = soundFile(ctx, i.composition);
      const kinds = await soundEffectKinds();
      const preset = VOICE_PRESETS.find((p) => p.id === i.preset)!;
      return checked(ctx, rel, () => {
        const { tree, element, effects } = putEffects(readTsx(ctx.project.dir, rel).tree, i.element, kinds, preset.effects);
        return { ...writeTsxTree(ctx.project.dir, rel, tree), composition: i.composition, element, preset: preset.id, effects };
      });
    },
  },
];
