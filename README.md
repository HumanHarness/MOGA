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
pnpm check:fast                   # GitHub CI 跑的：格式、lint（含设计 lint）、类型、快测
pnpm check                        # 本地 push 前（pre-push hook）：再加渲染测试、场景 CI、无头 Studio 测试
pnpm design                       # 由 design/axioms.json 重新生成 docs/design.md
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

按公理设计分层（`design/axioms.json`，矩阵见 [docs/design.md](docs/design.md)），每层只能依赖更低层，`pnpm lint` 检查。

| 层  | DP           | 路径                                                                                        |
| --- | ------------ | ------------------------------------------------------------------------------------------- |
| 1   | 场景文档模型 | `core/core.js`, `ops/project.mjs`, `tokens/`                                                |
| 2   | 确定性舞台   | `runtime/stage.html`, `runtime/runtime.js`, `runtime/components.js`, `ops/stage-server.mjs` |
| 3   | 规则集       | `core/lint.js`（数据级）, `runtime/inspect.js`（渲染级，检查时才注入）                      |
| 4   | 无头渲染     | `ops/render.mjs`                                                                            |
| 5   | 验证         | `ops/verify.mjs`（lint 汇总、golden 帧、报告）                                              |
| 6   | 操作入口     | `ops/registry.mjs`, `ops/context.mjs`, `cli/`, `mcp/`, `server/`                            |
| 7   | 评审         | `app/`（MOGA Studio：React 19 + StyleX + Astryx + Lucide）                                  |

工具：`scripts/design-lint.mjs`（设计 lint），`test/`（快测、渲染测试、无头 Studio），`docs/decisions/`（选型记录）。
