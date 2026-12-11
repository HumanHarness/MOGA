import type { MyCurvePreset } from '../ops/curve-preset-format.ts';

/** The fields a person sees, shared across projects. */
export type PersonalCurvePreset = Pick<MyCurvePreset, 'id' | 'name' | 'ease' | 'updated'>;
type CurvePresets = { presets: PersonalCurvePreset[]; synced: boolean; error?: string };
export type CurvePresetResults = {
  curve_presets: CurvePresets;
  save_curve_preset: CurvePresets & { preset: PersonalCurvePreset };
  delete_curve_preset: CurvePresets & { deleted: string };
};

export const curvePresetInputs = {
  curve_presets: { type: 'object', properties: {} },
  save_curve_preset: {
    type: 'object',
    required: ['name', 'ease'],
    properties: {
      name: { type: 'string', description: 'What it is called, 1 to 60 characters' },
      ease: { description: 'The ease, as set_param takes it' },
      id: { type: 'string', description: 'One of your presets to change instead of a new one' },
    },
  },
  delete_curve_preset: { type: 'object', required: ['id'], properties: { id: { type: 'string' } } },
} as const;
