# Browsing the Marketplace as on trymoga.app/market: kinds, orders, cards, a package's and an item's own view

## Sub-features

- The panel is laid out as the site's market (`studio/features/market.tsx`): the search with its order beside it (热门, 上升最快, 最新, 下载最多, 收藏最多, and 我的收藏 once signed in: `hub_search { sort }`, `hub_favorites`), then the site's twelve kind chips in its order: 全部, 工程, 素材包, 组件, 技能, 调色风格, 设计令牌, 规则, 图片, 视频, 音乐, 音效. Their labels, icons and colours are the site's, from core/labels.ts `ITEM_LOOK` and `MEDIA_LOOK` (a bundle a blue box, a component teal, a skill purple, a rule pink, a colour look clay, a token amber; a project green), kept in `studio/ui/labels.ts` (test/labels.test.ts keeps the copy) and given out by `studio/features/package-kinds.ts`.
- 全部 lists components and bundles (no kind, as the site), 工程 projects, 素材包 bundles: packages. 组件, 技能, 调色风格, 设计令牌 and 规则 list items one by one (`hub_items { kind }`), and the media chips media files (`hub_items { kind: media, type, use }`), from component packages, bundles and media packages alike (`studio/features/market-items.tsx`). A search under 全部 lists the packages, then every single item that matches under 单个素材 (`hub_items` with no kind, media too).
- The hot tags show under 全部, 工程 and 素材包 (the site's: up to 12, for that kind), as a filter; not for items or favorites.
- A package's card (`OnlineCard`, online.tsx), as the site's: its cover; what it is and what it holds as coloured chips with counts (素材包 · 5 个组件 · 1 个技能; `KindChips`); its title; two lines of what it is; who published it (MOGA's say MOGA 官方) with its downloads and favorites; and the Studio's own 导入 (or 更新, 打开工程) and link.
- An item's card (`ItemCard`): its cover (a component's frame; a skill or rule its kind's mark on its kind's tint; a picture itself; a video its poster, scrubbing its ten frames under the pointer; a sound its waveform with ▶, one sound at a time), its kind's chip and 来自 <package>, its title and words (a media file's credit), who published it, and 导入, which brings in that one alone (`hub_import { items: ["<kind>:<name>"] }`; a component package's one component as its package). 已导入 once in, on every card and view of it at once.
- A package's cover or title opens its page over the list (`studio/features/market-detail.tsx`): the cover; its kind chips; title, name and publisher; what it is; its tags (each a filter: pressed, the page closes onto the list narrowed to it); 导入/更新/打开工程 and 分享 (its page on trymoga.app); version, licence, downloads and ♡ favorites (pressed, kept or let go, signing in first: `hub_favorite`, `hub_unfavorite`); when it was updated; then, for a bundle, a project or a media package, 包含的内容: its items (`hub_info`, which marks each one this project has and what brings in just it), each with its own card.
- An item's cover or title opens it on its own (`studio/features/market-item-detail.tsx`), over the list or its package's page: large and playing before anything is imported. A video plays muted and looping from its file (a `<Video>`: muted so it may start by itself on iPad and in WebKit, its cover as the poster) with ▶/❚❚ and how far it is; a sound from its preview over its waveform, filled as far as it has played, with where it is and its length; a picture whole; anything else its cover. Then its kind, 属于素材包 <package> (pressed, that package's page), title, publisher, credit and words, its length, size, frame rate and licence, 导入 and 分享 (its own page on trymoga.app: `itemLink`). 返回 goes back and stops it; so does leaving the panel.
- The Hub counts none of that a download: the Studio asks for a file with `?preview=1`, and a later part of a file (a byte range from past its start) is never counted. The file answers byte ranges (206), which a video player needs to start and seek (WebKit plays no video from a server without).
- The empty states are the site's words: 没有找到素材。, 这周还没有上升的素材。 under 上升最快 with no words, 还没有收藏… under 我的收藏; 工程 with nothing says how to publish one.
- The list asks for the next page once it is scrolled within about a row of its end. The search runs on Enter only; a field cleared lists everything again. The library's 在线 does the same with the same cards (no detail view there).
- The empty conversation's 市场热门 shows the same package cards in a row that scrolls sideways.

## How to get to it (user POV)

Rail → 素材市场 → a chip, the order, words + Enter → press a card's picture or title → its page (a bundle's 包含的内容 → press an item → it plays) → 导入 → 返回.

## Driving it with verify-moga

- Against the live Hub: copy `examples/sample` to a scratch project, `MOGA_HUB_URL=https://hub.trymoga.app moga serve --project <it>`, then `cd studio && nsh test --target web test/market-like-site.test.tsx` (light and dark: the twelve chips and the order, 技能 as items, a search finding single items, @moga/footage's page with its items, its leaf-shadows clip playing and pausing, a whoosh heard in its own view and stopped by 返回, nothing in the library until 导入, then exactly that one). It imports `sfx/whoosh/whoosh-deep-04.ogg` the first time: start from a fresh copy to see that step.
- Against `pnpm hub:local --projects`: `test/market-browse.test.tsx` (the chips, Enter, a cleared field, 组件 as items), `test/market-detail.test.tsx` (a card's link, a package's page, 分享, 返回), `test/market-media.test.tsx` (the media chips) and `test/starters.test.tsx`.
- `node --test test/media-packages.test.ts`: a file as a preview is no download, byte ranges, `hub_info` marking a bundle's items imported.

## Gotchas

- trymoga.app builds the market pages when the site deploys, so a package published since has no page until the next site build; the Studio's 分享 copies the URL it will have.
- Words searched match the item's or package's name, title or words as one phrase: `whoosh-deep` finds it, `whoosh deep` does not (the Hub's search, the site's too).
- A component's or a composition's own view shows its cover; playing it there with its default params is the market preview tab's (next change).
- Seeing or hearing an item before `?preview=1` reached the deployed Hub counts one download a day per visitor (as the site's item pages do).
