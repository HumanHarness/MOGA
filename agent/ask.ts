// Asking the person before going on (DP8). A request of one sentence ("做个咖啡店的宣传片") leaves open what changes the
// whole film: its length, its look, its language, whether it has a voice. The agent asks those few with options the
// person taps, as Claude Code's AskUserQuestion does, and decides the rest itself. Claude Code asks with its own tool
// (engines.ts answers it through TurnInput.question); the API engines get ask_person, run here in the turn's process.
// Asking never holds the work up: with no answer after a few seconds the agent goes on with the option it recommends,
// and an answer the person gives later reaches it as their next message (steered into the turn, or a turn of its own).
// An offer of a Marketplace package is the exception: with no answer it goes on without it (import-consent.ts).
import { offersPackage } from '../core/package-offer.ts';
import type { Tools } from './api-chat.ts';
import type { Answers, Question, TurnInput } from './turn.ts';

export const ASK_TOOL = 'ask_person';
const schema = {
  type: 'object',
  required: ['questions'],
  properties: {
    questions: {
      type: 'array',
      minItems: 1,
      maxItems: 4,
      description: 'One to four questions, asked together on one card.',
      items: {
        type: 'object',
        required: ['question', 'options'],
        properties: {
          question: { type: 'string', description: 'The whole question, ending with a question mark, in the language the person writes in.' },
          header: { type: 'string', description: 'A tag of a word or two for it ("时长", "Look").' },
          options: {
            type: 'array',
            minItems: 2,
            maxItems: 4,
            description: 'Two to four distinct choices, the one you recommend first. Leave out "other": the person can always answer in their own words.',
            items: {
              type: 'object',
              required: ['label'],
              properties: {
                label: { type: 'string', description: 'One to five words.' },
                description: { type: 'string', description: 'What choosing it means for the film.' },
              },
            },
          },
          multiSelect: { type: 'boolean', description: 'Several may be picked (default: one).' },
        },
      },
    },
  },
};
export const ASK_DESCRIPTION =
  'Ask the person before you go on, when their request leaves open something that changes the whole film and that you cannot tell from it, the project or its taste: length, aspect, look, language, a voice or music. One call, one to four questions, each with two to four options they tap (they may also answer in their own words or skip). Ask once at the start, not about what you can decide well yourself (palette, easing, layout), and never in place of doing the work. Put the option you recommend first: if the person has not answered within a few seconds you go on with it, and their answer, if it comes, reaches you later as a message. Offering a package from the Marketplace is the exception: with no answer you go on without it. Write its name (@scope/name) in the option that uses it and in no option that goes without it.';

/** How long a question waits for the person before the agent goes on with what it recommends (MOGA_QUESTION_MS). */
export const questionMs = () => Number(process.env.MOGA_QUESTION_MS ?? 5000);
/** The answers when the person has not answered yet: each question's first option, the one the agent recommends; to an
 * offer of a package, none (silence is no yes to someone else's package). */
export const recommended = (qs: Question[]): Answers =>
  Object.fromEntries(
    qs.map((q) => [
      q.question,
      offersPackage(q)
        ? '(not answered yet: bring nothing in and go on without it; if they say yes later, it comes as a message, and then you bring it in)'
        : `${q.options[0]!.label} (your recommendation: the person has not answered yet; their answer may still come as a message)`,
    ]),
  );
const LATE = 'My answer to your earlier question (follow it where it differs from what you chose):';
/** A late answer, as the person's message to the agent that asked. */
export const lateAnswer = (qs: Question[], a: Answers) => `${LATE}\n\n${answersText(qs, a)}`;
export const isLateAnswer = (text: string) => text.startsWith(LATE);

/** The questions in a call, as asked: anything malformed is an error the agent reads and fixes. */
export function questionsOf(input: unknown): Question[] {
  const qs = (input as { questions?: unknown })?.questions;
  if (!Array.isArray(qs) || qs.length < 1 || qs.length > 4) throw new Error('questions: one to four');
  return qs.map((q: any, n) => {
    if (typeof q?.question !== 'string' || !q.question.trim()) throw new Error(`questions[${n}].question: the question`);
    const options = Array.isArray(q.options) ? q.options.filter((o: any) => typeof o?.label === 'string' && o.label.trim()) : [];
    if (options.length < 2 || options.length > 4) throw new Error(`questions[${n}].options: two to four, each with a label`);
    return {
      question: q.question.trim(),
      ...(typeof q.header === 'string' && q.header.trim() ? { header: q.header.trim() } : {}),
      options: options.map((o: any) => ({
        label: o.label.trim(),
        ...(typeof o.description === 'string' && o.description ? { description: o.description } : {}),
      })),
      ...(q.multiSelect ? { multiSelect: true } : {}),
    };
  });
}

/** What the agent reads back: each question and what the person said, or that they left it to the agent. */
export function answersText(qs: Question[], a: Answers): string {
  if (!Object.keys(a).length) return 'The person skipped the questions: decide these yourself, say what you chose, and go on.';
  return qs.map((q) => `${q.question}\n→ ${a[q.question] ?? '(skipped: decide yourself)'}`).join('\n\n');
}

/** ask_person for the API engines, beside MOGA's operations; nothing when the turn cannot ask. */
export function askTools(i: TurnInput): Tools {
  return {
    list: async () => (i.question ? [{ name: ASK_TOOL, description: ASK_DESCRIPTION, inputSchema: schema }] : []),
    async call(_name, input) {
      try {
        const qs = questionsOf(input);
        return { ok: true, text: answersText(qs, await i.question!(qs)) };
      } catch (e) {
        return { ok: false, text: (e as Error).message };
      }
    },
    close() {},
  };
}
