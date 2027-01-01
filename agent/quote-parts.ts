// The parts of what the agent reads for one quoted moment, for the Studio to show as a chip each (#1722): when and where
// it is, each element, the region, the keyframes. Every part's words are cut out of the very text the message carries
// (chats.ts quotePart), never written again here, so a chip cannot say other than what is sent.
import type { PromptElement, PromptParts } from '../core/types.ts';
import { whereOf } from '../ops/where.ts';
import type { Project } from '../ops/project.ts';
import type { Quote } from './chat-message.ts';

/** What `text` says of element `id`: its block with its source, or its line in the list of what is on screen then, and
 * what a picture among them was described as showing. */
function wordsOf(text: string, id: string): string {
  const out: string[] = [];
  const open = text.indexOf(`<element id="${id}"`);
  if (open >= 0) {
    const end = text.indexOf('</element>', open);
    out.push(text.slice(open, end < 0 ? undefined : end + '</element>'.length));
  } else {
    const line = text.split('\n').find((l) => l.startsWith(`    ${id} `) || l === `    ${id}`);
    if (line) out.push(line.trim());
  }
  const shows = text.split('\n').find((l) => l.trimStart().startsWith(`<shows element="${id}"`));
  if (shows) out.push(shows.trim());
  return out.join('\n');
}

/** The parts of quote `q`, whose words are `text`; null for one that is a single thing (a note, a message, an example). */
export function quoteParts(p: Project, q: Quote, text: string): PromptParts | null {
  if (q.kind !== 'moment') return null;
  const head = text.slice(0, text.indexOf('>') + 1);
  let elements: PromptElement[] = [];
  let more: string[] = [];
  try {
    const w = whereOf(p, q.composition, q);
    const words = (id: string) => wordsOf(text, id);
    elements = w.elements.map((e) => ({
      id: e.id,
      type: e.type,
      start: e.start,
      end: e.end,
      ...(e.inRange ? { inRange: e.inRange } : {}),
      ...(e.own ? { own: e.own } : {}),
      text: words(e.id),
    }));
    more = w.more ?? [];
  } catch {
    // a composition that does not read now: the moment alone is sent, and so shown
  }
  return {
    time: head,
    ...(q.region ? { region: /\sregion="[^"]*"/.exec(head)?.[0].trim() ?? '' } : {}),
    pages: text.match(/<in-page [\s\S]*?<\/in-page>/g) ?? [],
    elements,
    more,
    keys: text.match(/<keys [^>]*\/>/g) ?? [],
  };
}
