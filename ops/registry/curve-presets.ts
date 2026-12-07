// A person's own curve presets (ops/curve-presets.ts), kept in the MOGA home and with their MOGA Hub account: listed,
// saved and deleted here. Part of the operation registry (DP6), listed with the other things MOGA keeps for the person
// outside any project (home.ts).
import type { Operation } from '../operation.ts';
import { deletePreset, listPresets, savePreset } from '../curve-presets.ts';

const ANSWER =
  "Answers { presets: [{ id, name, ease, updated }], synced } (synced: the list was also brought in line with the account signed in to MOGA Hub; signed out or offline it is this computer's, and error says why it could not sync).";

export const CURVE_PRESET_OPERATIONS: Operation[] = [
  {
    name: 'curve_presets',
    fr: 'FR1',
    openWorld: true,
    description: `Your own curve presets, newest first: eases you keep to use again in any project (the Studio's curve area lists them as 我的预设; apply one with set_param ease). Kept on this computer, so they work signed out; signed in to MOGA Hub they are synced with the account first. ${ANSWER}`,
    input: { type: 'object', properties: {} },
    run: () => listPresets(),
  },
  {
    name: 'save_curve_preset',
    fr: 'FR1',
    writes: true,
    openWorld: true,
    description: `Keep an ease as one of your own curve presets (or with id, rename or change one): a speed curve [x1, y1, x2, y2], "linear", a spring { bounce, dur } or { stiffness, damping }, or a named curve such as "outBack(1.7)"; not a token, which belongs to its project (put_token keeps an ease in the project instead). ${ANSWER}`,
    input: {
      type: 'object',
      required: ['name', 'ease'],
      properties: {
        name: { type: 'string', description: 'What it is called, 1 to 60 characters' },
        ease: { description: 'The ease, as set_param takes it' },
        id: { type: 'string', description: 'One of your presets to change instead of a new one' },
      },
    },
    run: (_ctx, i) => savePreset({ name: i.name, ease: i.ease, id: i.id }),
  },
  {
    name: 'delete_curve_preset',
    fr: 'FR1',
    writes: true,
    destructive: true,
    openWorld: true,
    description: `Delete one of your own curve presets, on this computer and (once synced) on your account. ${ANSWER}`,
    input: { type: 'object', required: ['id'], properties: { id: { type: 'string' } } },
    positional: ['id'],
    run: (_ctx, i) => deletePreset(i.id),
  },
];
