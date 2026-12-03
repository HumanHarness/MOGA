// Messages from this device are not sent faster than a person writes them: one at least every two seconds and at most
// ten a minute, across every conversation and window. A send held back says how long to wait, and the words stay in the
// composer. A model service's own limits are said where they happen (model-limit.ts); this keeps one person from
// flooding a service (or a shared relay) by holding Return.
export const THROTTLE = { gapMs: 2000, perMinute: 10 };
const sent: number[] = [];

/** How long until a message may be sent (ms); 0 when it may now. */
export function sendWait(now = Date.now()): number {
  while (sent.length && sent[0]! <= now - 60_000) sent.shift();
  const gap = sent.length ? sent.at(-1)! + THROTTLE.gapMs - now : 0;
  const minute = sent.length >= THROTTLE.perMinute ? sent[sent.length - THROTTLE.perMinute]! + 60_000 - now : 0;
  return Math.max(0, gap, minute);
}
/** A message went. */
export function noteSent(now = Date.now()) {
  sent.push(now);
}
/** Forget what was sent (tests). */
export function resetSent() {
  sent.length = 0;
}
