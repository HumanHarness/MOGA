# MOGA

**Make Motion Graphic Easy to Adjust.** 动效是一份 JSON 文档，渲染是纯函数，所有能力都是带 JSON Schema 的操作：同一份注册表生成 CLI、MCP server 和 Studio 用的 HTTP API。Agent 做绝大部分工作，人在 Studio 里看 asset 和 composition、留评审意见。全部能在无头云端跑。

```
ops/registry.ts  ──►  moga <op> …            CLI（Agent、CI）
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

### 桌面 App（NSH 原生）

MOGA Studio 的桌面版用 [NSH](https://nsh.dev) 写：对话、素材、时间线都是原生组件，只有视频预览在 WebView 里（它就是渲染用的舞台页，所以看到的就是渲染出来的）。

```bash
pnpm serve                         # 先起 MOGA 服务（127.0.0.1:8790）
pnpm studio                        # 再起原生 App（macOS 上是 AppKit，带热重载）
```

- **对话**：和 Agent 聊这段视频。`@` 提到场景、轨道、图层、案例、模板；`/` 用技能（`/review`、`/mark`、`/fix-notes`、`/reuse`、`/lesson`）；在预览上圈一块区域就能引用那一帧。Agent 可以是 Claude Code、Codex（用你本机已登录的订阅）或 DeepSeek（OpenCode Go）。
- **素材**：时间线上选整段、当前画面、场景、轨道或图层，说「好」或「不好」并写一句为什么。不好的存成反例（之后每次检查都对照它，像失败的测试用例），好的存成正例，可以一键存成可复用的片段、轨道或整段模板。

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

MCP：仓库根的 `.mcp.json` 已配置 `moga mcp`，Claude Code 打开仓库即可用。要在任何文件夹里用，就全局加一次：`claude mcp add moga -s user -- node <仓库>/cli/moga.ts mcp`。一个 server 可以在所有工程之间切换：启动时用 `--project`，或者所在的文件夹，或者上次打开的工程。之后 `use_project`（工程 id 或文件夹）、`open_project` 和 `new_project` 都会切过去，再用 `import_file {path}` 把电脑上的文件导进来。

### 网页试用（trymoga.app）

不装任何东西：打开 [trymoga.app](https://trymoga.app)，选一家模型服务（DeepSeek、OpenCode Go、OpenRouter、Claude、OpenAI、Gemini 或自定义）填上自己的 key，说一句想要什么，Agent 就直接改右边的视频，改完能导出 MP4。可以先读入一个 GitHub 仓库，让它给这个项目做宣传片。整套操作、舞台和导出都跑在浏览器标签页里，工程存在浏览器本地；Cloudflare 上的 Worker 只替浏览器不能直连的服务转发请求，不存任何东西。见 [ADR 0009](docs/decisions/0009-web-trial.md)。

```bash
pnpm web                           # 本地开发 → http://localhost:5173/
pnpm web:build                     # 构建到 web/dist
pnpm web:deploy                    # 构建并部署到 trymoga.app（需要 wrangler 登录）
```

## 项目结构

```
moga.json                 { name, tokens }
assets/<name>.json        可复用元素：type、props、anim、preview
compositions/<name>.json  时间线：scenes → layers（"use": "<asset>"）→ anim 段；notes
golden/                   CI 的基准帧
```

## 代码结构

按公理设计分层（`design/axioms.json`，矩阵见 [docs/design.md](docs/design.md)），每层只能依赖更低层，`pnpm lint` 检查。

| 层  | DP           | 路径                                                                                           |
| --- | ------------ | ---------------------------------------------------------------------------------------------- |
| 1   | 场景文档模型 | `core/core.ts`, `ops/project.ts`, `ops/library.ts`（案例和模板）, `tokens/`, `vendor/m3e-kit/` |
| 2   | 确定性舞台   | `runtime/stage.html`, `runtime/runtime.ts`, `ops/stage-server.ts`                              |
| 3   | 规则集       | `core/lint.ts`（数据级）, `runtime/inspect.ts`（渲染级，检查时才注入）                         |
| 4   | 无头渲染     | `ops/render.ts`                                                                                |
| 5   | 验证         | `ops/verify.ts`（lint 汇总、golden 帧、报告）                                                  |
| 5   | 对话         | `agent/`（Claude Code / Codex / DeepSeek 引擎），`skills/`                                     |
| 6   | 操作入口     | `ops/registry.ts`, `ops/context.ts`, `cli/`, `mcp/`, `server/`                                 |
| 7   | 评审         | `studio/`（桌面 App：NSH），`app/`（浏览器版：React 19 + StyleX）                              |
| 8   | 网页试用     | `web/`（标签页里跑操作、舞台和导出；`web/worker.ts` 无状态转发）                               |

工具：`scripts/design-lint.ts`（设计 lint），`test/`（快测、渲染测试、无头 Studio），`docs/decisions/`（选型记录）。
