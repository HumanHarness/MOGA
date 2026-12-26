// The engine page's way to MOGA's HTTP surface (/p/<id>/media, /footage, /baked, …) for the stages it opens to bake
// and picture (stage.ts). In a browser tab the service worker forwards those paths to MOGA (sw.ts); a web view of the
// phone app has none (WKWebView gives one only to domains an app binds), so there they went to the network and came
// back 404: a second baked in the app drew without its pictures, videos and fonts. With no service worker in charge
// they are answered here by MOGA directly.

type Ask = { method: string; url: string; headers: Record<string, string> };
type To = { head(status: number, headers: Record<string, string>): void; chunk(b: Uint8Array): void; end(): void };
let direct: ((r: Ask, to: To, closed: AbortSignal) => void) | null = null;

/** What answers MOGA's paths in this page when no service worker does (engine.ts, once MOGA has started). */
export function answerHere(answer: typeof direct) {
  direct = answer;
}
