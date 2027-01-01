// What a browser gives a page an agent outside MOGA handed over, set before the Studio's modules read it
// (studio/api.ts SERVED, features/incoming.ts).
import { UrlScheme } from 'nsh';
import process from 'process';

type Top = { mogaServed?: boolean; location: { origin: string; pathname: string } };
const origin = process.env.MOGA_SERVER ?? 'http://127.0.0.1:8790';
const g = globalThis as unknown as { top?: Top };
g.top ??= { location: { origin, pathname: '/' } };
g.top.mogaServed = true;
UrlScheme.url = () => `${origin}/?by=agent`;
