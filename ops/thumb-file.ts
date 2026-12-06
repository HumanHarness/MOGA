// What a cover's thumbnail is called and how big it may be, on its own so the Hub's Worker reads it without the
// encoder (ops/thumb.ts makes thumbnails).

/** How wide a thumbnail is: a card's width at twice the pixels, with room to spare. */
export const THUMB_WIDTH = 640;
/** The Hub takes a thumbnail of at most this (one is about 15 KB). */
export const MAX_THUMB = 256 * 1024;
/** The file a cover's thumbnail is kept as beside it on the Hub. */
export const thumbFile = (theme: string) => `${theme}.${THUMB_WIDTH}.webp`;
