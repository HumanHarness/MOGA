// The keys a press reports held, as the preview, the element list and the library read them: Shift, ⌘ (`platform`)
// and Ctrl (`control`).
export type Held = { shift?: boolean; platform?: boolean; control?: boolean } | undefined;

/** ⌘ on a Mac, Ctrl elsewhere (either is taken): the key that adds or takes out one item. */
export const togglesOne = (m: Held) => !!(m?.platform || m?.control);
