<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/readme/banner-dark.png">
    <img alt="MOGA：把人的品味变成 lint。动效交给 Agent，你只要说哪里不对。" src="docs/readme/banner-light.png" width="100%">
  </picture>
</p>

<p align="center">
  <b>Make Motion Graphics Easy to Adjust.</b><br>
  不用复杂，只要人的品味，和把上下文都交给 Agent 的好反馈。
</p>

<p align="center">
  <a href="https://trymoga.app"><b>在浏览器里试用</b></a> ·
  <a href="#快速开始">快速开始</a> ·
  <a href="#在-claude-code-或-codex-里用">MCP</a> ·
  <a href="docs/taste.md">品味如何变成规则</a> ·
  <a href="README.md">English</a>
</p>

<p align="center">
  <a href="LICENSE"><img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-4e5e8c"></a>
  <img alt="Runs headless" src="https://img.shields.io/badge/runs-headless-4e5e8c">
  <img alt="MCP server" src="https://img.shields.io/badge/MCP-server-4e5e8c">
  <img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-strict-4e5e8c">
</p>

---

每条宣传视频都从零开始。同样的话要说一遍又一遍（「卡片弹得太厉害」「这里落得太早」），AI 这条改好了，下一条又犯同样的错。

MOGA 把视频当代码：一条视频是一份 JSON 文档，渲染是纯函数，每个能力都是 Agent 能调用的操作。你说一句哪里不好，MOGA 就把它存成测试用例、提炼成 lint 规则，之后的每条视频都要过这条规则。**代码有 lint，现在品味也有了。**

## Agent 做视频

<p align="center"><img src="docs/readme/agents-zh.gif" alt="Claude Code 驱动 MOGA：找素材、导入、写合成、lint、渲染" width="100%"></p>

Claude Code、Codex 或 DeepSeek 通过 CLI 或 MCP server 驱动 MOGA：找到你电脑上的素材、写合成、跑 lint、渲染 MP4，全程无头运行，不用拖时间线。

## 你只说一次哪里不好

<p align="center"><img src="docs/readme/taste-zh.gif" alt="一条差评变成规则 calm-cards，lint 在另一条视频里拦住了同样的问题" width="100%"></p>

带评价的意见（「卡片弹得太厉害，像玩具」）就是你品味的一个案例。`distill` 量出这些案例的特征，提出规则（`enter.overshoot ≤ 0.055`），你接受后写进 `TASTE.md`。之后每条视频 `moga lint` 都会检查它，改动把它弄坏了 `moga ci` 就判失败。[品味如何变成规则 →](docs/taste.md)

## 做出来的样子

<p align="center"><img src="docs/readme/opener-zh.webp" alt="MOGA 用实拍素材和配乐渲染的宣传片开场" width="100%"></p>

这段宣传片开场由 Agent 用 MOGA 从头做到尾：实拍素材、按拍剪的配乐、M3 Expressive 的字体和动效，没有人手调过一个关键帧。换一组素材，镜头和节奏原样保留。

## 为什么靠得住

- **视频是文档。** 合成和素材都是 JSON 文件；颜色、圆角、弹簧都是设计 token（来自 m3e-kit 的 M3 Expressive），视频不会偏离设计系统。
- **逐帧精确、无头运行。** 笔记本上和 CI 里渲染出来的每一帧都一样，不需要显示器和 GPU。
- **给动效的 lint。** 数据级和渲染级规则逐帧检查，浅色深色都查：太快、没站稳、字太小、出安全区、对比度不足、布局重叠、指针没点中按钮。
- **品味是量出来的。** 好和不好的标记都是回归用例：标过「不好」的东西原样回来，就是错误而不是见仁见智。仿一条参考片？`compare` 会告诉你每个元素比参考片早到还是晚到、落得稳不稳。
- **一个注册表，三个入口。** 每个操作在 `ops/registry.ts` 里带 JSON Schema，CLI、MCP server 和 Studio 的 HTTP API 都由它生成，人能做的 Agent 都能做。
- **多语言。** 一份合成出多种语言，每种语言对照自己的 golden 帧检查。

## Studio

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/studio/feedback-dark.png">
    <img src="docs/studio/feedback-light.png" alt="MOGA Studio：和 Agent 对话、预览、反馈卡片和时间线" width="100%">
  </picture>
</p>

Studio 是人看片和评判的地方。播放视频，在画面上圈一块或在时间线上选一段，说「好」或「不好」并写一句为什么。和 Agent 聊你正在看的东西：`@` 场景、轨道、图层，`/review`、`/mark`、`/fix-notes`。桌面版用 [NSH](https://nsh.dev) 原生实现，只有预览是 WebView，而它就是渲染用的舞台页，所以看到的就是渲染出来的。

## 快速开始

```bash
pnpm install
pnpm build && pnpm serve          # Studio → http://127.0.0.1:8790/
pnpm studio                       # 原生桌面 Studio（先跑 pnpm serve）
```

在任意 MOGA 项目目录里：

```bash
moga help                          # 列出所有操作
moga lint teaser                   # 场景 lint（数据级 + 渲染级，浅色 + 深色）
moga add-note --composition teaser --t 6.4 --layer cta --verdict bad --text "按钮按下太快，晚半拍"
moga distill                       # 从好坏意见里提炼规则
moga still teaser 4.4 --theme dark # 无头渲染一帧
moga render teaser                 # MP4
moga ci                            # 每个 composition：lint + golden 帧比对 + contact sheet
```

### 在 Claude Code 或 Codex 里用

仓库根的 `.mcp.json` 已配置 `moga mcp`，Claude Code 打开仓库即可用。要在任何文件夹里用，就全局加一次：

```bash
claude mcp add moga -s user -- node <仓库路径>/cli/moga.ts mcp
```

一个 server 可以在所有工程之间切换：`use_project`、`open_project`、`new_project`，再用 `import_file` 把电脑上的文件导进来。渲染出的帧以图片返回，Agent 看得见自己做了什么。

## 项目结构

```
moga.json                 { name, tokens }
TASTE.md                  项目的风格、动效预设和学到的规则
assets/<name>.json        可复用元素：type、props、动效、preview
compositions/<name>.json  时间线：scenes → layers（"use": "<asset>"）→ 动效；notes
library/                  标记过的例子：好的拿来复用，不好的当回归用例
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

工具：`scripts/design-lint.ts`（设计 lint），`test/`（快测、渲染测试、无头 Studio），`docs/decisions/`（选型记录）。

```bash
pnpm check:fast   # GitHub CI 跑的：格式、lint（含设计 lint）、类型、快测
pnpm check        # push 前：再加渲染测试、场景 CI、无头 Studio 测试
```

## 许可

[MIT](LICENSE)。由 [HumanHarness](https://github.com/humanharness) 出品。
