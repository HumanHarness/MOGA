// A note's tag as the agent reads it: where it is, what it is about (its elements, nodes, track, region, mentions and
// picture), who wrote it and how it stands (its verdict, tags, the note it refines, the change it is about, its review
// and attempts). test/pointing-words.test.ts checks that every field add_note takes is said here or carried another way.
import { mentionAttrs, nodePaths, nodesAttr, type notesOf } from '../ops/feedback.ts';

/** The attributes of a <note> (or a <mention kind="note">) on `composition`. */
export function noteAttrs(n: ReturnType<typeof notesOf>[number], composition: string): string {
  return `id="${n.id}" composition="${composition}" t="${n.t}"${n.to !== undefined ? ` to="${n.to}"` : ''}${n.layer ? ` element="${n.layer}"` : ''}${n.layers?.length ? ` elements="${n.layers.join(', ')}"` : ''}${nodesAttr(nodePaths(n.targets, composition))}${n.track ? ` track="${n.track}"` : ''}${n.region ? ` region="x ${Math.round(n.region.x)}, y ${Math.round(n.region.y)}, w ${Math.round(n.region.w)}, h ${Math.round(n.region.h)} (composition pixels)"` : ''}${mentionAttrs(n.mentions)}${n.frames?.length ? ` picture="${n.frames.join(', ')}"` : ''} author="${n.author}" status="${n.status}"${n.verdict ? ` verdict="${n.verdict}"` : ''}${n.tags?.length ? ` tags="${n.tags.join(', ').replace(/"/g, "'")}"` : ''}${n.refines ? ` refines="${n.refines}"` : ''}${n.about ? ` change="${n.about}"` : ''}${n.review ? ` review="${n.review}"` : ''}${n.attempts?.length ? ` attempts="${n.attempts.length}"` : ''}`;
}
