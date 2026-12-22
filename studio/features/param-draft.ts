/** The values being set once the answer to a change of `name` to `v` is in: without it, unless it was set again meanwhile.
 * A change that set no value (a keyframe moved, eased or taken away) drew none, so what is there is another hold's. */
export function answeredDraft(drafts: Record<string, unknown>, name: string, v: unknown): Record<string, unknown> {
  if (v === undefined || drafts[name] !== v) return drafts;
  const { [name]: _, ...rest } = drafts;
  return rest;
}
