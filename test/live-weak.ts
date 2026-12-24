// A weak network between live sync's copies and their room (#2047): each copy's socket stays in order, as a WebSocket
// does, but every message waits its own seeded delay, so what one copy hears comes before or after what another hears.
// A link can be cut (a network switch: the copy notices at once, while what it had sent may still reach the room on the
// old connection, or be lost), cut right after its change reached the room (the answer lost), and a change can reach
// the room twice. A copy can be partitioned for a while (everything it sends or is sent waits until the network is
// back), and the room can restart. The harness counts what it carried: answer times, its backlog and peak memory.
import type { Socket } from '../ops/live-sync.ts';
import type { FromRoom } from '../hub/room.ts';
import type { memoryRoom } from './live-room.ts';

type Room = ReturnType<typeof memoryRoom>;
/** How a link behaves now. delay and jitter in ms; spike: the share of messages that wait ten times longer; dupe: the
 * share of changes sent twice; cut: the share of messages after which the link is cut; ackLoss: the share of changes
 * after which the link is cut once the room has them. */
export type Weather = {
  delay: number;
  jitter: number;
  spike: number;
  dupe: number;
  cut: number;
  ackLoss: number;
};
export const CALM: Weather = {
  delay: 1,
  jitter: 4,
  spike: 0,
  dupe: 0,
  cut: 0,
  ackLoss: 0,
};
export const STORM: Weather = {
  delay: 3,
  jitter: 40,
  spike: 0.05,
  dupe: 0.1,
  cut: 0.01,
  ackLoss: 0.04,
};

type Wire = {
  inner: Socket;
  outer: Socket;
  /** the copy has let this connection go, or never hears it again */
  dead: boolean;
  /** what is on its way, first sent first: each timer that fires delivers the next, since timers of different lengths
   * due at once can fire in either order on a busy machine, and a socket never does */
  upQueue: string[];
  downQueue: string[];
  /** when the last message each way is due */
  upAt: number;
  downAt: number;
  /** messages scheduled on this wire, either way, and those held by a partition */
  pending: number;
  heldUp: string[];
  heldDown: string[];
};
/** random: the link's own stream, so a link's choices do not shift with how other links' timers interleave */
type Link = {
  token: string;
  partitioned: boolean;
  wires: Wire[];
  you?: string;
  random: () => number;
};

export type NetStats = {
  messages: number;
  /** timers that fired in another order than their messages were sent (delivered in order all the same) */
  turned: number;
  dupes: number;
  cuts: number;
  ackCuts: number;
  partitions: number;
  restarts: number;
  /** the most messages on their way or held at once */
  backlog: number;
  /** ms from a copy sending a change to hearing the room applied it, on the same connection */
  answers: number[];
  /** the most resident memory seen, in bytes */
  rss: number;
};

/** stream(i): copy i's link's seeded random. */
export function weakNet(room: Room, stream: (i: number) => () => number, trace: (s: string) => void) {
  const links: Link[] = [];
  const stats: NetStats = {
    messages: 0,
    turned: 0,
    dupes: 0,
    cuts: 0,
    ackCuts: 0,
    partitions: 0,
    restarts: 0,
    backlog: 0,
    answers: [],
    rss: 0,
  };
  let weather = CALM;
  let inFlight = 0;
  const sentAt = new Map<string, number>();
  const sample = () => (stats.rss = Math.max(stats.rss, process.memoryUsage().rss));
  const sampler = setInterval(sample, 100);
  const wait = ({ random }: Link) => {
    const d = weather.delay + random() * weather.jitter;
    return random() < weather.spike ? d * 10 : d;
  };
  const busy = (w: Wire, by: number) => {
    w.pending += by;
    inFlight += by;
    stats.backlog = Math.max(stats.backlog, inFlight);
  };
  const up = (link: Link, w: Wire, sent: string) => {
    const at = (w.upAt = Math.max(w.upAt, Date.now() + wait(link)));
    busy(w, 1);
    w.upQueue.push(sent);
    setTimeout(() => {
      busy(w, -1);
      const text = w.upQueue.shift()!;
      stats.messages++;
      if (text !== sent) stats.turned++;
      w.inner.send(text);
      if (!text.startsWith('{"t":"change"')) return;
      if (link.random() < weather.dupe) {
        stats.dupes++;
        w.inner.send(text);
      }
      if (!w.dead && link.random() < weather.ackLoss) {
        stats.ackCuts++;
        cut(link, w, 'answer lost', true);
      }
    }, at - Date.now());
  };
  const down = (link: Link, w: Wire, sent: string) => {
    const at = (w.downAt = Math.max(w.downAt, Date.now() + wait(link)));
    busy(w, 1);
    w.downQueue.push(sent);
    setTimeout(() => {
      busy(w, -1);
      const data = w.downQueue.shift()!;
      if (data !== sent) stats.turned++;
      if (w.dead) return;
      stats.messages++;
      const m = JSON.parse(data) as FromRoom;
      if (m.t === 'state' || m.t === 'catchup') link.you = m.you;
      if (m.t === 'applied' && m.by === link.you) {
        const key = `${m.by}:${m.seq}`;
        const t0 = sentAt.get(key);
        if (t0 !== undefined) stats.answers.push(Date.now() - t0);
        sentAt.delete(key);
      }
      w.outer.onmessage?.({ data });
      if (!w.dead && link.random() < weather.cut) cut(link, w, 'cut');
    }, at - Date.now());
  };
  /** The copy loses the connection now. What it sent may still reach the room on the old one (the room closes that
   * connection only after it), or be lost with it (never when arrives: the answer to a change the room has is lost);
   * what the room sends on it is never heard. */
  const cut = (link: Link, w: Wire, why: string, arrives = false) => {
    if (w.dead) return;
    w.dead = true;
    stats.cuts++;
    trace(`${why} ${links.indexOf(link)}`);
    const lost = !arrives && (w.heldUp.length > 0 || link.random() < 0.5);
    busy(w, -w.heldUp.length - w.heldDown.length);
    w.heldUp = [];
    w.heldDown = [];
    // the room's side of the connection closes after the last message the copy sent on it arrives, or now
    setTimeout(() => w.inner.close(), lost ? 0 : Math.max(0, w.upAt - Date.now()) + 20);
    setTimeout(() => w.outer.onclose?.(), 0);
  };

  return {
    stats,
    set weather(w: Weather) {
      weather = w;
    },
    get weather() {
      return weather;
    },
    /** Forgets the send times of changes whose answer was lost (call when quiet). */
    forget() {
      sentAt.clear();
    },
    /** Nothing is on its way or held, and no copy is partitioned. */
    get quiet() {
      return inFlight === 0 && links.every((l) => !l.partitioned);
    },
    /** The connect function for copy i. */
    connect(i: number, token: string) {
      const link: Link = (links[i] ??= {
        token,
        partitioned: false,
        wires: [],
        random: stream(i),
      });
      return (): Socket => {
        const inner = room.connect(token);
        const outer: Socket = {
          onopen: null,
          onmessage: null,
          onclose: null,
          onerror: null,
          close: () => cut(link, w, 'let go'),
          send: (text) => {
            if (w.dead) return;
            if (text.startsWith('{"t":"change"')) {
              const seq = (JSON.parse(text) as { seq?: number }).seq;
              if (link.you && seq !== undefined) sentAt.set(`${link.you}:${seq}`, Date.now());
            }
            if (link.partitioned) {
              busy(w, 1);
              w.heldUp.push(text);
            } else up(link, w, text);
          },
        };
        const w: Wire = {
          inner,
          outer,
          dead: false,
          upQueue: [],
          downQueue: [],
          upAt: 0,
          downAt: 0,
          pending: 0,
          heldUp: [],
          heldDown: [],
        };
        link.wires = [...link.wires.filter((x) => !x.dead), w];
        inner.onopen = () => !w.dead && outer.onopen?.();
        inner.onclose = () => cut(link, w, 'closed');
        inner.onmessage = (e) => {
          if (w.dead) return;
          if (link.partitioned) {
            busy(w, 1);
            w.heldDown.push(String(e.data));
          } else down(link, w, String(e.data));
        };
        return outer;
      };
    },
    /** Copy i's network goes away (on) or comes back (off): held messages go on in order. */
    partition(i: number, on: boolean) {
      const link = links[i]!;
      if (link.partitioned === on) return;
      link.partitioned = on;
      if (on) stats.partitions++;
      trace(`${on ? 'offline' : 'online'} ${i}`);
      if (on) return;
      for (const w of link.wires) {
        const ups = w.heldUp.splice(0);
        const downs = w.heldDown.splice(0);
        busy(w, -ups.length - downs.length);
        if (w.dead) continue;
        for (const t of ups) up(link, w, t);
        for (const d of downs) down(link, w, d);
      }
    },
    partitioned: (i: number) => links[i]?.partitioned ?? false,
    /** Cuts copy i's connection, as a switch from one network to another does. */
    cut(i: number) {
      const w = links[i]?.wires.find((x) => !x.dead);
      if (w) cut(links[i]!, w, 'switch');
    },
    /** The room's Durable Object starts again: every connection drops. */
    restart() {
      stats.restarts++;
      trace('room restart');
      room.drop();
      room.restart();
    },
    stop() {
      clearInterval(sampler);
      sample();
    },
  };
}
export type WeakNet = ReturnType<typeof weakNet>;

/** p50, p95 and the most of a list of ms. */
export function spread(xs: number[]) {
  const s = [...xs].sort((a, b) => a - b);
  const at = (q: number) => s[Math.min(s.length - 1, Math.floor(q * s.length))] ?? 0;
  return { n: s.length, p50: at(0.5), p95: at(0.95), max: s.at(-1) ?? 0 };
}
