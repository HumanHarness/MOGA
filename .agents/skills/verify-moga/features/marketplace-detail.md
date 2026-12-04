# Browsing the Marketplace, a package's detail view and its link

## Sub-features

- Kind chips over the list: 全部 (every kind, projects too: `hub_search { kind: "all" }`; a Hub from before it answers with a page of components and bundles and a page of projects), 组件, 素材包, 工程. One definition (`studio/features/package-kinds.ts`) gives each its label, icon and colour, the cards' kind icons too. Each card keeps its own button (导入 or 打开工程).
- The list asks for the next page (`hub_search { offset }`, 30 a page) once it is scrolled within about a row of its end, with a small spinner under the cards, and stops when a page comes back short.
- The search runs on Enter only; a field cleared lists everything again. The library's 在线 does the same (its Enter otherwise opens the first item found).
- The empty conversation's 市场热门 shows the Marketplace's own cards (`OnlineCard`) in a row that scrolls sideways, importing exactly as the panel does; once one is in, the composer is handed a message that uses it. It has no detail view (no room for one over the conversation).
- A press on a card's cover or title in the Marketplace panel opens the package's detail view over the list: the cover in the theme on screen, the title, the publisher (Avatar) and version, what a bundle or project holds, downloads (`imports` from `hub_search`), the description, and the card's own button (导入, 更新, 打开工程) with 分享 right of it. Nothing more is fetched: `hub_search` already answers with all of it.
- 返回 goes back to the list, which stayed mounted under the detail view, so its scroll is where it was.
- 分享 on the detail view and the link button on every card (the library's 在线 too) copy the package's page on trymoga.app, `https://trymoga.app/market/<name without @>` (moga-site `src/lib/hub-pages.ts` `packageSlug`), and say so in a notice. A package taken off the Hub (`listed: false`) has no link.
- The copy is made during the press itself, so it works in the web app's frame on trymoga.app as on the desktop.

## How to get to it (user POV)

Rail → 素材市场 → press a card's picture or title → the detail view; 分享 (round button beside 导入) → notice 已复制 <title> 的链接; 返回 → the list. On any card, the link button at its bottom right copies the same page.

## Driving it with verify-moga

- `pnpm hub:local --projects`, `MOGA_HUB_URL=http://127.0.0.1:8788 moga serve --project <a copy of examples/sample>`, then `cd studio && nsh test --target web test/market-browse.test.tsx` (the chips, Enter, a cleared field), `test/starters.test.tsx` (the starter's cards and an import from them) and `test/market-detail.test.tsx` (light and dark: the card's link, the detail view, 分享, 返回; checks the clipboard holds the page's URL).

## Gotchas

- `node --test test/project-packages.test.ts` covers `kind: "all"` and `offset` against the Hub.
- 全部 needs the Hub deployed with `kind=all`; until then the operation asks twice (no kind, then projects) and puts the projects after the rest.

- trymoga.app builds the market pages when the site deploys, so a package published since has no page until the next site build.
- The library's 在线 section has the link button but no detail view.
