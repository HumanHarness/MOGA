// Messages a person (or an orchestrator) sends while a conversation's turn is running. By default they steer it: the
// turn reads them before its next step and goes on with them. Queued, they wait for a turn of their own once this one
// ends. Either way they show in the conversation at once, marked, and can be taken back until they are read.
export type Later = 'pending' | 'steered' | 'queued';
type M = { id: string; later?: Later };
type C<T extends M> = { id: string; messages: T[] };
const waiting = (m: M) => m.later === 'pending' || m.later === 'queued';

export class Held<T extends M, Ch extends C<T>> {
  private on = new Map<string, Ch>();
  /** Queued messages taken out of their conversation to start a turn of their own (next), until they are in it again
   * (add, after) or their turn failed to start (arrived), as `${chat}\n${id}`. */
  private away = new Set<string>();
  /** Whether this queued message is out of its conversation on its way to a turn of its own (agent/ask-turn.ts
   * turnEnded): from the turn before it ending until its own starts, which may wait on the project's lock a while. */
  moving(chat: string, id: string) {
    return this.away.has(`${chat}\n${id}`);
  }
  /** The message is back in its conversation, or will not be. */
  arrived(chat: string, id: string) {
    this.away.delete(`${chat}\n${id}`);
  }
  start(c: Ch) {
    this.on.set(c.id, c);
  }
  end(c: Ch) {
    if (this.on.get(c.id) === c) this.on.delete(c.id);
  }
  /** The conversation as its running turn has it, when one is running. */
  running(id: string) {
    return this.on.get(id);
  }
  /** A message sent while the turn runs: steered into it, or queued for a turn of its own. */
  add(c: Ch, m: T, queue: boolean) {
    m.later = queue ? 'queued' : 'pending';
    c.messages.push(m);
    this.arrived(c.id, m.id);
    return m;
  }
  /** What to steer in now: the messages waiting to be read, marked read. */
  take(c: Ch) {
    const ms = c.messages.filter((m) => m.later === 'pending');
    for (const m of ms) m.later = 'steered';
    return ms;
  }
  /** After the turn: the first message it did not read, taken out to be sent again as a turn of its own. */
  next(c: Ch) {
    const k = c.messages.findIndex(waiting);
    const m = k < 0 ? undefined : c.messages.splice(k, 1)[0];
    if (m) this.away.add(`${c.id}\n${m.id}`);
    return m;
  }
  /** A new turn's messages: what still waits goes after the turn's own reply, in the order it was sent. */
  after(c: Ch, ...turn: T[]) {
    const rest = c.messages.filter(waiting);
    c.messages = [...c.messages.filter((m) => !waiting(m)), ...turn, ...rest];
    for (const m of turn) this.arrived(c.id, m.id);
  }
  /** Takes back a message the turn has not read. */
  withdraw(c: Ch, id: string) {
    const k = c.messages.findIndex((m) => m.id === id && waiting(m));
    if (k < 0) throw new Error(`message ${id} is not waiting: it was read already, or is not in this conversation`);
    c.messages.splice(k, 1);
    return { withdrawn: id };
  }
}
