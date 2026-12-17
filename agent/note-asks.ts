// What the notes a message hands over ask of the agent beyond their words (docs/decisions/feedback.md#note-skill): a
// note that names a skill (a / in the Studio, kept as skill:<name>) asks for that skill, and a picture it names
// (media:<id>, or media:<path> in notes written before ids) is a reference to look at. Every engine hears a person as text, so a picture reaches it through look.
import { notesOf } from '../ops/feedback.ts';
import type { Project } from '../ops/project.ts';
import type { NoteReply } from '../core/types.ts';
import { mediaKind } from '../ops/references.ts';
import { filePath } from '../ops/media-ids.ts';
/** A quote as a message carries it (agent/chat.ts Quote): only a note's are read. */
type Quoted = { kind: string; composition?: string; on?: string; id?: string };

/** The skills the quoted notes name, and the line that asks the agent to look at their reference pictures, if any. */
export function noteAsks(p: Project, quotes: Quoted[] = []): { skills: string[]; look: string[] } {
  // the note's own, then its replies' (a follow-up names a skill or brings a picture the same way)
  const notes = quotes.flatMap((q) =>
    q.kind === 'note' && !q.on && q.composition !== undefined ? notesOf(p, q.composition).filter((n) => n.id === q.id) : [],
  );
  const mentions = notes.flatMap((n) => [...(n.mentions ?? []), ...(n.thread ?? []).flatMap((r) => r.mentions ?? [])]);
  const skills = [...new Set(mentions.filter((k) => k.startsWith('skill:')).map((k) => k.slice('skill:'.length)))];
  const pictures = [...new Set(mentions.filter((k) => k.startsWith('media:') && mediaKind(filePath(p.dir, k.slice('media:'.length))) === 'image'))];
  return {
    skills,
    look: pictures.length
      ? [
          `Reference pictures the person attached to the notes (${pictures.join(', ')}): look { media } at each before you change anything, and match what it shows.`,
        ]
      : [],
  };
}

/** One reply of a note's thread as the agent's trail gives it: who, what they said and pointed at, what a fix changed. */
export function threadBrief(
  r: Pick<NoteReply, 'author' | 'text' | 'mentions'> & { change?: { fields: { path: string; before?: unknown; after?: unknown }[] } },
) {
  return {
    author: r.author,
    text: r.text,
    ...(r.mentions?.length ? { mentions: r.mentions } : {}),
    ...(r.change ? { changed: r.change.fields.map((f) => ({ path: f.path, before: f.before, after: f.after })) } : {}),
  };
}
