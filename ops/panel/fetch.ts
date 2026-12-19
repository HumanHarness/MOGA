// What a view's `fetch` does. A view has no network of its own: this computer's own servers ask nobody who they are, and
// MOGA's runs any operation posted to it, so a view let reach 127.0.0.1 for another program would hold every operation.
// Each request goes out from here instead: to a host the person accepted, never on to where an answer redirects, with a
// header that MOGA's own servers refuse (ops/stage-server.ts listen), and never to this computer under another name.
import dns from 'node:dns';
import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import net, { BlockList } from 'node:net';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { reachesHost } from '../../core/extension-manifest.ts';
import { FROM_EXTENSION } from '../stage-server.ts';

const METHODS = ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE'];
/** The connection's own, and ours. */
const OURS = /^(?:host|connection|content-length|transfer-encoding|upgrade|te|trailer|expect|keep-alive|proxy-.*|x-moga-.*)$/i;
const QUIET_MS = 60_000;
/** An answer is held in memory here and again in the view, which has 128 MB. */
export const MAX_ANSWER = 16 * 1024 ** 2;

export type Asked = { url: string; method?: string; headers?: Record<string, string>; body?: string };

const here = new BlockList();
here.addSubnet('127.0.0.0', 8, 'ipv4');
here.addSubnet('0.0.0.0', 8, 'ipv4');
here.addSubnet('169.254.0.0', 16, 'ipv4');
here.addAddress('::1', 'ipv6');
here.addAddress('::', 'ipv6');
here.addSubnet('fe80::', 10, 'ipv6');
/** This computer, or an address only this link has. */
export function isHere(address: string): boolean {
  const four = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(address)?.[1] ?? address;
  return here.check(four, net.isIPv6(four) ? 'ipv6' : 'ipv4');
}
/** Looks a name up as Node does, and refuses one that leads here: only `localhost` may. */
const lookup: net.LookupFunction = (name, options, done) =>
  dns.lookup(name, { ...options, all: true }, (e, found) => {
    if (e) return done(e, []);
    if (name !== 'localhost' && found.some((f) => isHere(f.address))) return done(new Error(`${name} is another name of this computer`), []);
    if (options.all) return done(null, found);
    done(null, found[0]!.address, found[0]!.family);
  });

/** Sends it and answers as soon as the headers are there. Refused before anything is sent when the host is not among
 * `hosts`. */
export function send(hosts: readonly string[], asked: Asked, signal: AbortSignal): Promise<http.IncomingMessage> {
  const { url, method = 'GET', headers = {}, body } = asked;
  if (typeof url !== 'string' || !reachesHost(hosts, url)) throw new Error('The extension may not reach this address');
  if (!METHODS.includes(method)) throw new Error(`A view sends ${METHODS.join(', ')}`);
  if (body !== undefined && typeof body !== 'string') throw new Error('The body of a request is text');
  const own = Object.entries(headers).filter(([k, v]) => typeof v === 'string' && !OURS.test(k));
  const to = new URL(url);
  return new Promise((ok, no) => {
    const req = (to.protocol === 'https:' ? https : http).request(to, {
      method,
      headers: { ...Object.fromEntries(own), [FROM_EXTENSION]: '1', ...(body === undefined ? {} : { 'content-length': Buffer.byteLength(body) }) },
      lookup,
      signal,
      // a connection of its own: none is shared with MOGA's requests
      agent: false,
    });
    req.setTimeout(QUIET_MS, () => req.destroy(new Error('The address did not answer')));
    req.on('error', no);
    req.on('response', ok);
    req.end(body);
  });
}

/** What a view's `fetch` is answered: the body in base64, as it may be a picture. */
export async function answer(hosts: readonly string[], asked: Asked, signal: AbortSignal) {
  const res = await send(hosts, asked, signal);
  const chunks: Buffer[] = [];
  let bytes = 0;
  for await (const c of res as AsyncIterable<Buffer>) {
    bytes += c.length;
    if (bytes > MAX_ANSWER) throw new Error(`The answer is larger than ${MAX_ANSWER / 1024 ** 2} MB`);
    chunks.push(c);
  }
  const headers = Object.fromEntries(Object.entries(res.headers).map(([k, v]) => [k, Array.isArray(v) ? v.join(', ') : (v ?? '')]));
  const body = Buffer.concat(chunks);
  // text as text: decoding it in the view would cost its 100 ms
  const text = !/^(?:image|audio|video|font)\/|^application\/octet-stream/.test(headers['content-type'] ?? '');
  return { status: res.statusCode!, headers, ...(text ? { text: body.toString('utf8') } : { base64: body.toString('base64') }) };
}

/** Saves what `url` answers as `file`, a new one, and leaves none when it fails. */
export async function save(hosts: readonly string[], url: string, file: string, max: number, signal: AbortSignal): Promise<void> {
  const res = await send(hosts, { url }, signal);
  if (res.statusCode !== 200) {
    res.destroy();
    throw new Error(`The service answered ${res.statusCode}, not the file`);
  }
  let bytes = 0;
  const count = new Transform({
    transform(chunk: Buffer, _, done) {
      bytes += chunk.length;
      done(bytes > max ? new Error(`The file is larger than ${max / 1024 ** 3} GB`) : null, chunk);
    },
  });
  try {
    await pipeline(res, count, fs.createWriteStream(file, { flags: 'wx' }), { signal });
    if (!bytes) throw new Error('The service sent an empty file');
  } catch (e) {
    fs.rmSync(file, { force: true });
    throw e;
  }
}
