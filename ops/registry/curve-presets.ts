// A person's own curve presets (ops/curve-presets.ts), kept in the MOGA home and with their MOGA Hub account: listed,
// saved and deleted here. Part of the operation registry (DP6), listed with the other things MOGA keeps for the person
// outside any project (home.ts).
import { rpcOperation, type Operation } from '../operation.ts';
import { deletePreset, listPresets, savePreset } from '../curve-presets.ts';

const ANSWER =
  "Answers { presets: [{ id, name, ease, updated }], synced } (synced: the list was also brought in line with the account signed in to MOGA Hub; signed out or offline it is this computer's, and error says why it could not sync).";

export const CURVE_PRESET_OPERATIONS: Operation[] = [
  rpcOperation('curve_presets', {
    fr: 'FR1',
    openWorld: true,
    description: `Your own curve presets, newest first: eases you keep to use again in any project (the Studio's curve area lists them as 我的预设; apply one with set_param ease). Kept on this computer, so they work signed out; signed in to MOGA Hub they are synced with the account first. ${ANSWER}`,
    run: () => listPresets(),
  }),
  rpcOperation('save_curve_preset', {
    fr: 'FR1',
    writes: true,
    openWorld: true,
    description: `Keep an ease as one of your own curve presets (or with id, rename or change one): a speed curve [x1, y1, x2, y2], "linear", a spring { bounce, dur } or { stiffness, damping }, or a named curve such as "outBack(1.7)"; not a token, which belongs to its project (put_token keeps an ease in the project instead). ${ANSWER}`,
    run: (_ctx, i) => savePreset(i),
  }),
  rpcOperation('delete_curve_preset', {
    fr: 'FR1',
    writes: true,
    destructive: true,
    openWorld: true,
    description: `Delete one of your own curve presets, on this computer and (once synced) on your account. ${ANSWER}`,
    positional: ['id'],
    run: (_ctx, i) => deletePreset(i.id),
  }),
];
