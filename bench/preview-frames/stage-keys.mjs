// The stage plays a baked second only by the key the host hands it (runtime/baked.ts, since #983): the benches hand
// them as Studio does (studio/features/bake-preview.ts handKeys), each second's key from bake_status for one preview
// variant, then the frame parts when frame preview is on.
import { bakeVariant } from '../../core/bake-key.ts';
import { bakeScaleOf, previewScaleOf } from '../../core/bake-scale.ts';

/** bake_status for `look` (as the bench bakes it) with its keys, handed to the stage in `page`; answers the status. */
export async function handStageKeys(page, registry, ctx, look) {
  const theme = look.theme ?? 'light';
  const st = await registry.run('bake_status', { ...look, theme, keys: true }, ctx);
  const variant = bakeVariant(theme, look.motion ?? 'full', bakeScaleOf(look.scale), previewScaleOf(look.previewScale), look.group ?? '');
  const seconds = st.segments ?? Object.fromEntries((st.frameParts ?? []).map((p) => [p.second, p.segment]));
  await page.evaluate((keys) => window.MOGA.refreshBake(keys), { variant, seconds });
  if (look.framePreview) await page.evaluate((parts) => window.MOGA.frameParts(parts), st.frameParts ?? []);
  return st;
}
