// A composition's ground: the colour it paints behind its elements. A composition made since grounds became optional
// says "transparent" (new_composition writes it): nothing is painted, so the Studio's preview shows its own panel
// through and a render with an alpha channel keeps it. A document that names no background was made before and keeps
// the surface it always painted ([decision](../docs/decisions/document-model.md#transparent-ground)).

/** What a top-level composition that names no background paints: the surface, as every one did before. */
export const DEFAULT_GROUND = '{md.sys.color.surface}';
/** The background that paints nothing. */
export const CLEAR = 'transparent';
/** What a picture with no alpha channel (an MP4, a JPEG) shows where a composition is transparent: black, as editors
 * and encoders fill it. Contrast is never judged against it (knownGround). */
export const MATTE = '#000000';

/** The background a top-level composition paints, given its meta.background. */
export const groundOf = (background: string | undefined): string => background || DEFAULT_GROUND;
/** Whether a background paints nothing. */
export const isClear = (background: string | undefined): boolean => background === CLEAR;
/** The one rule for what text is judged against when nothing of its own composition lies under it: the ground of
 * the group it is in, else the top-level composition's, or undefined when neither paints one. Undefined means the
 * backdrop is not known here and contrast is not judged at all (no error, no review): a composition is often nested
 * in another that paints the ground, so a transparent one checked on its own says nothing about how it reads there,
 * and an export may lay it over any footage. axe-core reports such text as "incomplete" rather than pass or fail;
 * captions over unknown video carry their own outline, shadow or backing box
 * ([decision](../docs/decisions/document-model.md#transparent-ground)). */
export const knownGround = (group: string | undefined, top: string | undefined): string | undefined =>
  group && !isClear(group) ? group : isClear(groundOf(top)) ? undefined : groundOf(top);
/** What text is judged against, level by level: the topmost box under it in its own composition (a picture's is "",
 * not judged), else that level's known ground, else what the composition holding it draws under that spot (`outer`,
 * for text in a composition element: the parent's boxes, then its ground, up to the top level). Undefined all the way
 * up: not judged. */
export const behindText = (box: string | undefined, ground: string | undefined, outer: () => string | undefined): string | undefined =>
  box !== undefined ? box : ground !== undefined ? ground : outer();
