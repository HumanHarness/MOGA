// Whether the person said yes to a package before an agent in their conversation imports it (hub_import). A package is
// someone else's text, which the agent then follows, so neither silence nor the agent's own recommendation is a yes:
// this is read from what the person did in the conversation, not left to the prompt (docs/decisions/hub.md#agents-look).
import { namesPackage, optionText } from '../core/package-offer.ts';
import { isLateAnswer } from './ask.ts';
import type { Message } from './chat-message.ts';
import type { Question } from './turn.ts';

/** An answer says yes to a package when the option picked names it and another does not (that one goes without it), or
 * when the person wrote their own words to a question that names it, which the agent reads. */
function accepts(q: Question, answer: string, name: string): boolean {
  const names = (o: Question['options'][number]) => namesPackage(optionText(o), name);
  const picked = q.options.filter((o) => answer === o.label || answer.startsWith(`${o.label}, `) || answer.includes(`, ${o.label}`));
  if (picked.length) return picked.some(names) && !q.options.every(names);
  return namesPackage(q.question, name) || q.options.some(names);
}

/** Whether the person agreed to this package (its name, without a version) in these messages. */
export function agreedTo(messages: Message[], name: string): boolean {
  return messages.some((m, k) => {
    if (m.role === 'agent')
      return !!m.asks?.some((a) => a.allow && a.questions?.some((q) => a.answers?.[q.question] && accepts(q, a.answers[q.question]!, name)));
    // a late answer is read from its question above; an orchestrator's message and a report are not the person's
    if (m.from || isLateAnswer(m.text)) return false;
    if (namesPackage(m.text, name)) return true;
    // offered in words, by an agent that cannot put up a card: their next message is the answer, which the agent reads.
    // One sent while that reply was being written stands after it too, and answers nothing in it
    if (m.later || m.early) return false;
    const before = messages.slice(0, k).findLast((x) => x.later !== 'steered');
    return before?.role === 'agent' && !before.asks?.length && namesPackage(before.text, name);
  });
}

type Chats = { get(id: string): { messages: Message[]; parent?: string } };

/** Refuses an agent's import the person has not said yes to, with how to ask. */
export function needConsent(chats: Chats, by: { chat: string } | undefined, asked: string): void {
  if (!by) return;
  const name = asked.replace(/(?<=.)@.*$/, '');
  for (let id: string | undefined = by.chat; id;) {
    const c = chats.get(id);
    if (agreedTo(c.messages, name)) return;
    id = c.parent;
  }
  throw new Error(
    `the person has not said yes to ${name}, so it is not brought in. If you have not asked, ask once: name it (${name}) in the option that uses it, and in no option that goes without it. If you asked and they have not answered, go on without it; a yes that comes later lets you bring it in.`,
  );
}
