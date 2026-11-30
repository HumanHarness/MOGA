# 0002 · 一个操作注册表，三个入口；Studio 只看 asset 和 composition

- 状态：已采纳（PR #1 评审意见）
- 日期：2026-11-30

## 背景

第一版 Studio 把图层树、Inspector、时间轴、lint 面板都摆在界面上，太复杂。评审意见：默认 keep it simple；参考 Cloudflare Forge，把所有功能用 MCP / CLI 暴露；界面上只需要看到 asset 和 composition。

## 决定

1. **注册表是唯一来源。** `ops/registry.mjs` 里每个操作有名字、说明、JSON Schema 和实现。CLI、MCP server、HTTP API 都由它生成；Studio 没有私有接口，只调 `POST /api/ops/<name>`。这和 Forge 的思路一致：Forge 从一份 OpenAPI 生成 `cf` CLI、MCP server 和 SDK，表面层都不手写。我们的"API 描述"就是注册表本身。
2. **编辑交给 Agent。** 改属性、打关键段、JSON Patch、lint、渲染、CI 都是操作。`patch_composition`（RFC 6902）是通用的精确修改方式，其余是常用快捷操作。
3. **Studio 只做人必须做的事：** 看 composition 和 asset、播放和拖动时间、看检查状态、在某一刻留评审意见。Agent 通过 CLI/MCP 改了文件，Studio 通过 `/api/events` 实时刷新。
4. **前端栈：** React 19、StyleX（`@stylexjs/unplugin`）、Astryx（`@astryxdesign/core`）、Lucide（经 Astryx `Icon` 渲染）、Oxlint、oxfmt。Studio 主题用 `defineTheme` 继承 Astryx neutral，颜色从 `tokens/tokens.json`（M3e token）映射，所以界面和动画用同一套 token。
5. **Base UI 暂不引入。** Astryx 不依赖 Base UI，现有界面需要的控件（导航、滑杆、按钮、文本框、状态点）它都有。等需要 Astryx 没有的原语时再加。

## 操作清单

| 类别       | 操作                                                                                 |
| ---------- | ------------------------------------------------------------------------------------ |
| 读         | `info` `list_assets` `get_asset` `list_compositions` `get_composition` `list_tokens` |
| 写         | `put_asset` `put_composition` `patch_composition` `set_props` `set_keyframe`         |
| 评审       | `list_notes` `add_note` `resolve_note`                                               |
| 检查与渲染 | `lint` `still` `sheet` `render` `ci`                                                 |

MCP 里 `still` 和 `sheet` 会把 PNG 作为图片返回，模型改完能立刻看到那一帧。
