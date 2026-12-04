// A Marketplace package's public page on the product site, and copying it to share. trymoga.app builds one page per
// listed package at /market/<its name without the @> (moga-site src/lib/hub-pages.ts packageSlug), with its cover as
// the picture a chat shows for the link.
import { Clipboard } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { here } from '../scope';
import { tell } from '../store';

export const MARKET_URL = 'https://trymoga.app/market';

/** The package's page: https://trymoga.app/market/moga/motion for @moga/motion. */
export const marketLink = (name: string) => `${MARKET_URL}/${name.replace(/^@/, '').split('/').map(encodeURIComponent).join('/')}`;

/** Puts the package's page on the clipboard and says so. Called straight from a press: in the browser the copy needs
 * the press itself (the web app runs in a frame of trymoga.app, where only a copy made during a gesture is allowed). */
export function copyMarketLink(c: { name: string; title: string }) {
  const url = marketLink(c.name);
  const w = here();
  const failed = () => w.run(() => tell(tr('market.link_not_copied', { url })));
  void Clipboard.writeText(url).then((r) => (r === 'failed' ? failed() : w.run(() => tell(tr('market.link_copied', { title: c.title })))), failed);
}
