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

/** One item's page: /market/moga/footage/media/footage/leaf-shadows-mp4 for a bundle's file (a media file's extension
 * after a dash, as moga-site itemSlug makes it); a component package's one component is its package's page. */
export const itemLink = (i: { kind: string; name: string; whole?: boolean; package: { name: string } }) =>
  i.whole
    ? marketLink(i.package.name)
    : `${marketLink(i.package.name)}/${i.kind}/${(i.kind === 'media' ? i.name.replace(/\.([a-z0-9]+)$/i, '-$1') : i.name).split('/').map(encodeURIComponent).join('/')}`;

/** Puts the package's page on the clipboard and says so. Called straight from a press: in the browser the copy needs
 * the press itself (the web app runs in a frame of trymoga.app, where only a copy made during a gesture is allowed). */
export function copyMarketLink(c: { name: string; title: string }, url = marketLink(c.name)) {
  const w = here();
  const failed = () => w.run(() => tell(tr('market.link_not_copied', { url })));
  void Clipboard.writeText(url).then((r) => (r === 'failed' ? failed() : w.run(() => tell(tr('market.link_copied', { title: c.title })))), failed);
}
