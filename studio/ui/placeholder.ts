// A picture's blurred placeholder (a ThumbHash in base64, ops/placeholder.ts) as a picture an Image shows until its
// own `src` has loaded (`placeholder`), the real one fading in over it (FADE_MS). Decoded once per hash.
import { thumbHashToDataURL } from 'thumbhash';

/** How long a loaded picture fades in over its placeholder. */
export const FADE_MS = 240;

const seen = new Map<string, string>();

/** The placeholder's picture (a data URL), or undefined without one or when it does not decode. */
export function placeholderUrl(hash: string | undefined): string | undefined {
  if (!hash) return undefined;
  let url = seen.get(hash);
  if (url === undefined) {
    try {
      url = thumbHashToDataURL(Uint8Array.from(atob(hash), (c) => c.charCodeAt(0)));
    } catch {
      url = '';
    }
    seen.set(hash, url);
  }
  return url || undefined;
}
