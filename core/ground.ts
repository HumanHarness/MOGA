// A composition's ground: the colour it paints behind its elements. A composition made since grounds became optional
// says "transparent" (new_composition writes it): nothing is painted, so the Studio's preview shows its own panel
// through and a render with an alpha channel keeps it. A document that names no background was made before and keeps
// the surface it always painted ([decision](docs/decisions/document-model.md#transparent-ground)).

/** What a top-level composition that names no background paints: the surface, as every one did before. */
export const DEFAULT_GROUND = '{md.sys.color.surface}';
/** The background that paints nothing. */
export const CLEAR = 'transparent';
/** What a picture with no alpha channel (an MP4, a JPEG) shows where a composition is transparent: black, as editors
 * and encoders fill it. Contrast is judged against it there. */
export const MATTE = '#000000';

/** The background a top-level composition paints, given its meta.background. */
export const groundOf = (background: string | undefined): string => background || DEFAULT_GROUND;
/** Whether a background paints nothing. */
export const isClear = (background: string | undefined): boolean => background === CLEAR;
/** What is seen behind a composition's elements, given its background (top-level: undefined is the old surface): a
 * transparent one shows the matte. */
export const seenGround = (background: string | undefined): string => (isClear(groundOf(background)) ? MATTE : groundOf(background));
