// The Marketplace operations' Hono client types: the core copies stay the same as ops/, and wrong inputs or results do
// not compile.
import { requestOperation } from '../studio/operation-client.ts';

type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;

const sameSorts: Same<import('../core/market-rpc.ts').HubSort, import('../ops/hub.ts').HubSort> = true;
const sameTypes: Same<import('../core/market-rpc.ts').MediaFileType, import('../ops/media-meta.ts').MediaFileType> = true;
const sameUses: Same<import('../core/market-rpc.ts').MediaUse, import('../ops/media-meta.ts').MediaUse> = true;
const sameMedia: Same<import('../core/market-rpc.ts').MediaInfo, import('../ops/media-meta.ts').MediaInfo> = true;
const sameItem: Same<import('../core/market-rpc.ts').HubItem, import('../ops/hub.ts').HubItem> = true;
const sameInfo: Same<import('../core/market-rpc.ts').HubInfo, import('../ops/hub.ts').HubInfo> = true;
const sameFavorite: Same<import('../core/market-rpc.ts').HubFavorite, import('../ops/hub.ts').HubFavorite> = true;
const sameStage: Same<import('../core/market-rpc.ts').MarketStage, import('../ops/market-preview.ts').MarketStage> = true;
const sameSearch: Same<import('../core/operation-rpc.ts').RpcResults['hub_search'], Awaited<ReturnType<typeof import('../ops/hub.ts').searchFor>>> = true;
const sameItems: Same<import('../core/operation-rpc.ts').RpcResults['hub_items'], Awaited<ReturnType<typeof import('../ops/hub.ts').itemsFor>>> = true;
const sameHot: Same<import('../core/operation-rpc.ts').RpcResults['hub_hot_tags'], Awaited<ReturnType<typeof import('../ops/hub.ts').hotTags>>> = true;
const sameHubInfo: Same<import('../core/operation-rpc.ts').RpcResults['hub_info'], Awaited<ReturnType<typeof import('../ops/hub.ts').infoFor>>> = true;
void [sameHubInfo, sameSorts, sameTypes, sameUses, sameMedia, sameItem, sameInfo, sameFavorite, sameStage, sameSearch, sameItems, sameHot];

async function marketplace(base: string) {
  // @ts-expect-error a search is sorted one of the Hub's ways
  void requestOperation(base, 'hub_search', { sort: 'best' });
  // @ts-expect-error media is a picture, a video or a sound
  void requestOperation(base, 'hub_items', { kind: 'media', type: 'gif' });
  // @ts-expect-error a preview names the item
  void requestOperation(base, 'market_preview', { name: 'score-reel' });
  const found = await (await requestOperation(base, 'hub_search', {})).json();
  if (found.ok) found.result.packages.map((p) => p.imported?.version.trim());
  const info = await (await requestOperation(base, 'hub_info', { name: 'score-reel' })).json();
  if (info.ok) info.result.items?.map((i) => i.import.trim());
  const favs = await (await requestOperation(base, 'hub_favorites', {})).json();
  // @ts-expect-error a package taken off the Hub has no card
  if (favs.ok) favs.result.favorites.map((f) => f.package.name);
}
void marketplace;
