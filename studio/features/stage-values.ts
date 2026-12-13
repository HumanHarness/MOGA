// What the timeline's value column shows for an attribute written as keys or an expression: the engine's own value at a
// time (runtime/engine-stage.ts `values`), so the Studio never evaluates the composition's source itself.
import { measure } from './preview-stage';

/** Each attribute's value at t (default: the frame shown), at its element's own time, keyed `<id>/<attr>`: a number
 * as written, keyed or worked out (an expression's too), a string or a boolean; null where the engine has none of
 * those. Only the engine's page answers: null from the DOM stage, after its wait. */
export async function valuesAt(wants: { id: string; attr: string }[], t?: number): Promise<Record<string, unknown> | null> {
  const m = await measure('values', { wants, ...(t !== undefined ? { t } : {}) });
  return m && (m.values ?? {});
}
