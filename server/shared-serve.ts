// Who the one `moga serve` of a MOGA home is for, and when it leaves (docs/decisions/shared-serve.md#life). It says who
// it is (GET /api/serve) and what it is used for (GET /api/serve/work), holds a stream open for each desktop app that
// uses it (GET /api/serve/app; the app's end closes it, however it ends), and hands over to a newer MOGA that asks (POST /api/serve/handover). Started by a program, it
// leaves when nobody uses it: no request open, no agent's session, no job, nothing on its way to a room. With the app
// gone and nothing else there that is at once; otherwise ten minutes later, so an agent that calls now and then does not
// start it each time. One a person started in a terminal stays until they stop it. The lock goes last, so whoever comes
// in that moment is answered or finds no serve and starts one, never one that is leaving. Finding it is
// ops/shared-serve.ts's.
import type { IncomingMessage, RequestListener, ServerResponse } from 'node:http';
import { atLeast, type ServeInfo } from '../core/serve-info.ts';
import { log } from '../core/log.ts';
import { json } from '../ops/stage-server.ts';
import { BEAT_MS, keepAlive } from './stream.ts';

const PACE = {
  /** how long nobody uses it before it leaves, when no app was the last to go */
  idle: 10 * 60_000,
  /** how often it looks at what no request tells it of: jobs that end, a room that has taken the last change */
  look: 1000,
  /** an app's requests end together, in any order: what is still open this long after is somebody else's */
  gone: 500,
  /** how often an app's stream says something (./stream.ts) */
  beat: BEAT_MS,
};

export type Uses = {
  /** agents' sessions open */
  sessions(): number;
  /** what they asked over the channel and wait for (mcp/door.ts): a handover waits for it too */
  calls(): number;
  /** programs that borrow memory from its broker (ops/broker.ts), but for those it started itself */
  borrowers(): number;
  /** jobs, turns and downloads at work: it neither leaves nor hands over before they end */
  jobs(): number;
  /** projects with changes on their way to their room */
  unsent(): number;
};

export type SharedServe = {
  /** Answers /api/serve itself and counts every other request `next` answers. */
  handler(next: RequestListener): RequestListener;
  /** Starts looking for the moment to leave; `leave` is called once, with why. */
  start(leave: (why: string) => void): void;
};

export function sharedServe(o: {
  info: () => ServeInfo;
  uses: Uses;
  /** whether it leaves when nobody uses it */
  leaves: boolean;
  /** told when a newer MOGA asks for its place: no new job from then on */
  handingOver: () => void;
  pace?: typeof PACE;
}): SharedServe {
  const pace = o.pace ?? PACE;
  // requests open, the event streams among them; calls: those that are not a stream of the Studio's, which a handover
  // does not wait for
  let open = 0;
  let calls = 0;
  let apps = 0;
  /** requests ever asked: one that came as the app went is somebody else's */
  let asked = 0;
  /** the app was the last to use it: it leaves as soon as nothing is at work */
  let appWasLast = false;
  let since = Date.now();
  let handing = false;
  let left = false;
  let leave: (why: string) => void = () => {};

  const look = () => {
    if (left) return;
    const go = (why: string) => {
      left = true;
      log('info', 'serve.leaves', { data: { why } });
      leave(why);
    };
    const jobs = o.uses.jobs();
    if (handing) return void (calls || o.uses.calls() || jobs || go('a newer MOGA takes over'));
    if (!o.leaves) return;
    const others = open || o.uses.sessions() || o.uses.borrowers();
    if (others) appWasLast = false;
    if (others || jobs || o.uses.unsent()) since = Date.now();
    else if (appWasLast) go('the app was closed');
    else if (Date.now() - since >= pace.idle) go('nobody uses it');
  };

  const app = (res: ServerResponse) => {
    apps++;
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive' });
    res.write('\n');
    keepAlive(res, pace.beat);
    res.on('close', () => {
      const until = asked;
      if (!--apps) setTimeout(() => ((appWasLast = asked === until), look()), pace.gone);
    });
  };

  const own = async (req: IncomingMessage, res: ServerResponse, path: string) => {
    if (path === '/api/serve' && req.method === 'GET') return json(res, 200, o.info());
    if (path === '/api/serve/work' && req.method === 'GET') return json(res, 200, { agents: o.uses.sessions(), jobs: o.uses.jobs(), unsent: o.uses.unsent() });
    if (path === '/api/serve/app' && req.method === 'GET') return app(res);
    if (path === '/api/serve/handover' && req.method === 'POST') {
      let body = '';
      for await (const chunk of req) body += chunk;
      const { version } = JSON.parse(body) as { version: string };
      if (atLeast(o.info().version, version)) return json(res, 409, { error: `this MOGA is ${o.info().version}` });
      if (!handing) {
        handing = true;
        log('info', 'serve.handover', { data: { to: version } });
        o.handingOver();
      }
      return json(res, 200, { jobs: o.uses.jobs() });
    }
    json(res, 404, { error: 'not found' });
  };

  return {
    handler: (next) => (req, res) => {
      // on a connection kept open from before it left: whoever asks finds the next one
      if (left) return void res.writeHead(503, { connection: 'close' }).end();
      const path = (req.url || '/').split('?')[0]!;
      const mine = path === '/api/serve' || path.startsWith('/api/serve/');
      const call = !mine && !path.endsWith('/api/events');
      asked++;
      open++;
      if (call) calls++;
      since = Date.now();
      appWasLast = false;
      res.on('close', () => {
        open--;
        if (call) calls--;
        since = Date.now();
      });
      if (!mine) return next(req, res);
      own(req, res, path).catch((e: Error) => (res.headersSent ? res.destroy() : json(res, 400, { error: e.message })));
    },
    start: (then) => {
      leave = then;
      setInterval(look, pace.look).unref();
    },
  };
}
