// What an imported media file keeps (FR1.2): the info its package gave it (use, loop, tempo, key, who made it, what a
// camera Log file was recorded in) and the package it came from with its licence, beside its id in library/media.json,
// and its description, so the project still credits it, the next search finds it by those words, and packing it again
// carries them on. A description or info the project already has for the file is its own and is kept.
import { describedRef, descriptionOf, writeDescription } from './descriptions.ts';
import { colourAt, givenOf, idOf, setColour, setFrom, setGiven } from './media-ids.ts';
import type { ItemsManifest } from './package-format.ts';
import type { Project } from './project.ts';

/** After an import: each of these media items of the package gets its info, origin and description in the project. */
export function keepMediaInfo(p: Project, m: ItemsManifest, names: string[]): void {
  for (const name of names) {
    const it = m.items.find((i) => i.kind === 'media' && i.name === name);
    const id = it && idOf(p.dir, `media/${name}`);
    if (!it || !id) continue;
    setFrom(p.dir, id, { package: m.name, version: m.version, license: m.license });
    const given = givenOf(p.dir, id);
    const { use, loop, bpm, key, credit } = it.media ?? {};
    const fill = Object.fromEntries(
      Object.entries({ use, loop, bpm, key, credit }).filter(([k, v]) => v !== undefined && given[k as keyof typeof given] === undefined),
    );
    if (Object.keys(fill).length) setGiven(p.dir, id, fill);
    // what it was recorded in, unless the project already says
    if (it.media?.colour && !colourAt(p.dir, `media/${name}`)) setColour(p.dir, id, it.media.colour);
    const ref = describedRef(`media:${id}`, p.dir).ref;
    const had = descriptionOf(p, ref);
    if (it.description && (!had || had.stale)) writeDescription(p, ref, { text: it.description });
  }
}

/** The credit lines for the project's media that name who made them, or came under a licence that asks for credit:
 * "Title by Author (source), licence", ready to paste under a video. */
export function mediaCredits(
  p: Project,
  table: Record<
    string,
    { path: string; info?: { credit?: { author?: string; source?: string; title?: string; license?: string } }; from?: { package: string; license: string } }
  >,
) {
  const out: { media: string; path: string; line: string }[] = [];
  for (const [id, e] of Object.entries(table)) {
    const c = e.info?.credit;
    const license = c?.license ?? e.from?.license;
    if (!c?.author && !license?.startsWith('CC-BY')) continue;
    const title =
      c?.title ??
      e.path
        .split('/')
        .at(-1)!
        .replace(/\.[^.]+$/, '');
    const by = c?.author ? ` by ${c.author}` : e.from ? ` from ${e.from.package}` : '';
    const line = `${title}${by}${c?.source ? ` (${c.source})` : ''}${license ? `, ${license}` : ''}`;
    out.push({ media: `media:${id}`, path: e.path, line });
  }
  return out.sort((a, b) => a.line.localeCompare(b.line));
}
