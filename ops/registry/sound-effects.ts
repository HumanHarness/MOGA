// A sound's own effects (docs/decisions/media.md#sound-effects): list_sound_effects says which effects a sound may
// hold and every value each takes (name, range, unit, default, whether it keys), as a plugin host reads a plugin's
// parameters; add_sound_effect puts one inside an <Audio> or a <Video>, after the ones it holds (they run in order).
// Its values are then changed and keyframed as any node's are (set_param, edit_elements keyframes), and it is taken
// away with delete_elements. Part of the operation registry (DP6).
import { editTree } from '../../core/tsx-edits.ts';
import { findElement } from '../../core/tsx-attr.ts';
import { freeId, type TsxEl } from '../../core/tsx-tree.ts';
import { coded } from '../../core/error-code.ts';
import type { Operation } from '../operation.ts';
import { soundEffectKinds } from '../tsx-compile.ts';
import { readTsx, writeTsxTree } from '../tsx-nodes.ts';
import { attrSource, ok } from './tsx-elements.ts';
import { tsxOf } from './tsx-read.ts';
import { checked } from './tsx-ops.ts';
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
      const rel = tsxOf(ctx, { composition: i.composition });
      if (!rel) throw new Error(`${i.composition} is not a TSX composition: sound effects are nodes of a TSX <Audio> or <Video>`);
      const kind = (await soundEffectKinds()).find((k) => k.tag === i.effect)!;
      for (const name of Object.keys(i.values ?? {}))
        if (!kind.params.some((p) => p.id === name)) throw new Error(`<${kind.tag}> takes ${kind.params.map((p) => p.id).join(', ')}; not ${name}`);
      if (i.choice && !kind.choice) throw new Error(`<${kind.tag}> takes no choice: only <Eq> (shape) and <Denoise> (model) do`);
      if (i.choice && !kind.choice!.values.includes(i.choice))
        throw new Error(`<${kind.tag}> ${kind.choice!.id} is one of ${kind.choice!.values.join(', ')}; not ${i.choice}`);
      return checked(ctx, rel, () => {
        let tree = readTsx(ctx.project.dir, rel).tree;
        const found = findElement(tree, i.element);
        if ('why' in found) throw new Error(found.why);
        if (found.el.tag !== 'Audio' && found.el.tag !== 'Video')
          throw new Error(`${i.element} is a <${found.el.tag}>: an effect goes in an <Audio> or a <Video>`);
        const taken = new Set(ids(tree.root));
        if (i.id && taken.has(i.id)) throw coded('element/taken', { id: i.id }, `there is already an element "${i.id}"`);
        const id =
          i.id ??
          freeId(
            kind.tag.replace(/^./, (c) => c.toLowerCase()),
            taken,
          );
        const attrs: Record<string, string> = {};
        if (i.choice) attrs[kind.choice!.id] = `"${i.choice}"`;
        for (const [k, v] of Object.entries(i.values ?? {})) attrs[k] = attrSource(v as number);
        // worked out on the whole file before the others run: always first
        const at = kind.tag === 'Denoise' ? 0 : Math.min(i.at ?? found.el.children.length, found.el.children.length);
        tree = ok(editTree(tree, { edit: 'add', parent: found.path.join('/'), element: { tag: kind.tag, id, attrs }, at }));
        writeTsxTree(ctx.project.dir, rel, tree);
        return { composition: i.composition, element: found.el.id, effect: { id, tag: kind.tag, attrs } };
      });
    },
  },
];
