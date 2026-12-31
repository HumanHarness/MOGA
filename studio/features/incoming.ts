import { UrlScheme } from 'nsh';
import { SERVED, WEB } from '../api';
import { parsePlace, type Place } from '../../core/place-link.ts';

/** The address this page was opened at, the web version's or the one `moga serve` serves: what it names is opened as the
 * app starts (App.tsx start). */
export const incoming: Place =
  WEB || SERVED ? parsePlace(UrlScheme.url() ?? (globalThis as unknown as { top?: { location: { href: string } } }).top?.location.href) : {};
