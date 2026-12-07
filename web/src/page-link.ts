// The engine worker's line to its page (docs: "Web engine in a worker"): set once the worker has started, so the
// engine can ask the page for what needs a document (a stage in an iframe, sound decoded by the page's audio).
import type { Channel } from './rpc.ts';

let link: Channel | null = null;
export const setPage = (c: Channel) => void (link = c);
/** The page's channel; only the engine worker has one. */
export function page(): Channel {
  if (!link) throw new Error('no page to ask: this runs outside the engine worker');
  return link;
}
export const hasPage = () => link !== null;
