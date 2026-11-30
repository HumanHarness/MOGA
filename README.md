# MOGA

**Make Motion Graphic Easy to Adjust.** 动效是一份 JSON 文档，渲染是纯函数，所有能力都是带 JSON Schema 的操作：同一份注册表生成 CLI、MCP server 和 Studio 用的 HTTP API。Agent 做绝大部分工作，人在 Studio 里看 asset 和 composition、留评审意见。全部能在无头云端跑。

```
ops/registry.mjs  ──►  moga <op> …            CLI（Agent、CI）
   19 个操作      ──►  moga mcp               MCP server（每个操作一个 tool，渲染结果以图片返回）
   JSON Schema    ──►  POST /api/ops/<op>      Studio（React）只用这些
```

## 快速开始

```bash
pnpm install
pnpm build && pnpm serve          # Studio → http://127.0.0.1:8790/
pnpm check                        # 格式、lint、类型、操作 + MCP 测试、场景 CI、无头 Studio 测试
```

在任意 MOGA 项目目录里：

```bash
moga help                          # 列出所有操作
moga lint teaser                   # 场景 lint（数据级 + 渲染级，浅色 + 深色）
moga set-keyframe --composition teaser --scene intro --layer headline --prop y --to 500 --at 0.3
moga add-note --composition teaser --t 6.4 --layer cta --text "按钮按下太快，晚半拍"
moga still teaser 4.4 --theme dark # 无头渲染一帧
moga render teaser                 # MP4
moga ci                            # 每个 composition 和 asset：lint + golden 帧比对 + contact sheet
```

MCP：仓库根的 `.mcp.json` 已配置 `moga mcp`，Claude Code 打开仓库即可用。

## 项目结构

```
moga.json                 { name, tokens }
assets/<name>.json        可复用元素：type、props、anim、preview
compositions/<name>.json  时间线：scenes → layers（"use": "<asset>"）→ anim 段；notes
golden/                   CI 的基准帧
```

## 代码结构

| 路径                      | 内容                                                                     |
| ------------------------- | ------------------------------------------------------------------------ |
| `core/core.js`            | 弹簧闭式解与收敛时间、DTCG token 解析、资产展开、按时间求值、数据级 lint |
| `runtime/`                | 舞台 `renderFrame(t)`、渲染级检查；`components.js` 是 m3e-kit 的占位组件 |
| `ops/`                    | 项目读写、无头渲染器、操作注册表                                         |
| `cli/`, `mcp/`, `server/` | 由注册表生成的三种入口                                                   |
| `app/`                    | MOGA Studio：React 19 + StyleX + Astryx + Lucide，主题来自 M3e token     |
| `test/`                   | 操作、MCP、无头 Studio 测试                                              |
| `docs/decisions/`         | 架构与选型记录                                                           |
