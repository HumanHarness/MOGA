// A reply that announces its next step and calls nothing ends the turn with that step never done. DeepSeek does it
// often: "现在按 1920×1080 / 60fps 渲染成片到 out/final.mp4。" or "Fixing and adding tunable params so later tweaks stay
// small:" as the whole last message, and the film is never exported (5 of 8 Studio runs on DeepSeek V4.1 Flash). The
// api loop (api-chat.ts) sends such a turn on, up to GO_ON times, instead of ending it.

/** How many times one turn is sent on after a reply that announced a step it did not take. */
export const GO_ON = 2;

/** The last sentence of a reply, without Markdown marks around it. A full stop ends a sentence only before a space or
 * the end, so out/final.mp4 stays whole. */
function lastSentence(text: string): string {
  const line =
    text
      .split('\n')
      .map((l) => l.replace(/^[\s>*#\-+\d.)]*/, '').replace(/[*_`\s]+$/, ''))
      .filter(Boolean)
      .at(-1) ?? '';
  const parts = line.split(/(?<=[。！!？?])|(?<=\.)\s+/).filter((s) => s.trim());
  return (parts.at(-1) ?? '').trim();
}

const ZH = /^(现在|接下来|下面|下一步|马上|随后|紧接着|让我|我(来|将|会|要|先|再|现在|接着|马上|这就|去|准备))/;
const EN =
  /^((now|next|then),?\s+(i\b|i'll|let\b|we\b|[a-z]+ing\b)|let me\b|let's\b|i'll\b|i will\b|i'm going to\b|i am going to\b|going to\b|[a-z]+ing\b.*\bnow\.?$)/i;
/** Said of something already done, or to the person: not a step still to take. */
const DONE_ZH = /已|了|完成/;
const DONE_EN = /\b(done|finished|complete|completed|ready|has been|have been|is now|are now)\b/i;
const TO_PERSON = /你|您|\byou\b|\byour\b/i;

/** Whether a reply ends by announcing a step it is about to take (and so should have called a tool for). */
export function announced(text: string | null | undefined): boolean {
  const t = (text ?? '').trim();
  if (!t) return false;
  const s = lastSentence(t);
  if (!s || /[?？]$/.test(s)) return false;
  // "Fixing and adding…:", "接下来：": a list or a call was to follow
  if (/[:：]$/.test(s) || /(…|\.\.\.)$/.test(s)) return true;
  if (TO_PERSON.test(s)) return false;
  // "Code layers don't render — I'll rebuild the ring with shapes.": the step may open any clause of the sentence
  const clauses = s.split(/\s*(?:—|–|;|；|，|,)\s*/);
  if (clauses.some((c) => ZH.test(c))) return !DONE_ZH.test(s);
  if (clauses.some((c) => EN.test(c))) return !DONE_EN.test(s);
  return false;
}

/** What a turn that stopped on an announced step is sent, in the conversation as the person's next message. */
export const goOn = (cut: boolean) =>
  cut
    ? 'Your reply was cut off. Go on from where it stopped.'
    : 'You announced a next step but called no tool, so nothing ran and the turn would end here. Take that step now with a tool call, and go on until everything the person asked for is done (files they asked for included). If it is all done already, say so in one line instead.';
