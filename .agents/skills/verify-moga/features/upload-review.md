# Upload review on MOGA Hub

## Sub-features

- A person's upload (`hub_publish`) answers `visibility: private`: it is in no search, `/v1/items`, hot tags or `/r/registry.json`, but `/v1/packages/<name>`, its file and covers open by their URLs with `x-robots-tag: noindex, nofollow`. Its owner imports it by name.
- Its owner asks for it to be listed: `hub_request_public <name>`, `hub_publish --request_public`, the publish dialog's 申请公开 (Request publication), or the send button on its row in Settings › 账号. 我的 shows 私有, 等待审核, or 未通过 with the reason.
- MOGA (a person who runs the Hub, signed in: `hub_me` staff; `MOGA_HUB_TOKEN` on a local Hub) reviews: `moga hub-review --list` (or `--full`, `--state all`), `--approve <id,id|name>`, `--reject <id> --reason …`, `--trust`. Approved: listed. Rejected: private, with the reason shown to the owner only. Rejecting a public package takes it down.
- An update of a public package from an untrusted owner waits (`waiting`, the version `pending`, request `scope: version`) while the approved version stays listed and latest. Approved, it becomes the latest; rejected, the package stays as it was.
- `/v1/packages/<name>` with MOGA's token answers `moderation` (owner, trusted, the request waiting) for the site's inline admin controls; `/v1/me` answers `admin: true`.
- `hub_trust <user id> [--trusted false] [--quota <bytes>]`: a trusted publisher's uploads and requests are public at once. `hub_users` lists people with their private space (used, quota), packages and pending requests.
- The private space holds 1 GB by default: cloud saves plus private packages, each content counted once. An upload past it is refused with what is left and what it needs.
- Packages published before review stay public.

## How to get to it (user POV)

Studio: Settings › 账号 › sign in → library item › 发布到素材市场… → 谁能看到: 私有：只有你能看到 / 申请公开 → 发布 → the toast says it was saved privately or sent for review; 我的 shows its state.

## Driving it with verify-moga

- `pnpm hub:local --sign-in-as Vain`, then in a project `MOGA_HUB_URL=http://127.0.0.1:8788 moga hub-publish <tag> 1.0.0 --request_public`; `MOGA_HUB_TOKEN=<the local admin token> moga hub-review --list`, `--approve <id>`; `moga hub-mine` shows the state.
- `node --test test/hub-review.test.ts` covers the Hub routes, the operations, the CLI and MCP.

## Gotchas

- `hub/migrations/0012_review.sql` must be applied before the Worker that reads `visibility` is deployed.
- Private means unlisted, not secret: anyone given the link can open it ([decision](../../../../docs/decisions/hub.md#review)).
