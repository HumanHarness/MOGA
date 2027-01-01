import { UrlScheme } from 'nsh';
import { SERVED, WEB } from '../api';
import { parsePlace, type Place } from '../../core/place-link.ts';

/** The address this page was opened at, the web version's or the one `moga serve` serves: what it names is opened as the
 * app starts (App.tsx start). */
export const incoming: Place =
  WEB || SERVED ? parsePlace(UrlScheme.url() ?? (globalThis as unknown as { top?: { location: { href: string } } }).top?.location.href) : {};

/** This page is for looking at the film and commenting on it: an agent outside MOGA handed over its address, and did not
 * ask for the whole Studio (`mode=studio`). It starts as the preview with the rail at the right, where a browser beside
 * the agent's own window has its free side (docs/decisions/studio.md#review-page). */
export const reviewing = !!incoming.outside && incoming.mode !== 'studio';
/** Where a choice about how the window is laid out is kept: a page for looking keeps its own, so moving things there
 * leaves the person's Studio as they laid it out. */
export const layoutKey = (key: string) => (reviewing ? `${key}.review` : key);
