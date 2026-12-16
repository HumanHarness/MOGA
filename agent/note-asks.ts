// What the notes a message hands over ask of the agent beyond their words (docs/decisions/feedback.md#note-skill): a
// note that names a skill (a / in the Studio, kept as skill:<name>) asks for that skill, and a picture it names
// (media:<path>) is a reference to look at. Every engine hears a person as text, so a picture reaches it through look.
import { notesOf } from '../ops/feedback.ts';
import type { Project } from '../ops/project.ts';
import { mediaKind } from '../ops/references.ts';
/** A quote as a message carries it (agent/chat.ts Quote): only a note's are read. */
type Quoted = { kind: string; composition?: string; on?: string; id?: string };

/** The skills the quoted notes name, and the line that asks the agent to look at their reference pictures, if any. */
export function noteAsks(p: Project, quotes: Quoted[] = []): { skills: string[]; look: string[] } {
  const mentions = quotes.flatMap((q) =>
    q.kind === 'note' && !q.on && q.composition !== undefined ? (notesOf(p, q.composition).find((n) => n.id === q.id)?.mentions ?? []) : [],
  );
  const skills = [...new Set(mentions.filter((k) => k.startsWith('skill:')).map((k) => k.slice('skill:'.length)))];
  const pictures = [...new Set(mentions.filter((k) => k.startsWith('media:') && mediaKind(k) === 'image'))];
  return {
    skills,
    look: pictures.length
      ? [
          `Reference pictures the person attached to the notes (${pictures.join(', ')}): look { media } at each before you change anything, and match what it shows.`,
        ]
      : [],
  };
}
