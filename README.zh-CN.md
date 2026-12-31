<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/banner-dark.png">
    <img alt="MOGA：把人的品味变成 lint。动效交给 Agent，你只要说哪里不对。" src="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/banner-light.png" width="100%">
  </picture>
</p>

<p align="center">
  <b>Make Motion Graphics Easy to Adjust.</b><br>
  不用复杂，只要人的品味，和把上下文都交给 Agent 的好反馈。
</p>

<p align="center">
  <a href="#下载"><b>下载 0.3.0</b></a> ·
  <a href="https://app.trymoga.app">在浏览器里试用</a> ·
  <a href="#快速开始">快速开始</a> ·
  <a href="#在-deepseek-harnessclaude-code-或-codex-里用">MCP</a> ·
  <a href="https://github.com/HumanHarness/MOGA/blob/main/docs/taste.md">品味如何变成规则</a> ·
  <a href="https://github.com/HumanHarness/MOGA/blob/main/docs/guides/README.md">做片指南</a> ·
  <a href="#社区">社区</a> ·
  <a href="https://github.com/HumanHarness/MOGA/blob/main/README.md">English</a>
</p>

<p align="center">
  <a href="https://github.com/HumanHarness/MOGA/blob/main/LICENSE"><img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-4e5e8c"></a>
  <img alt="Runs headless" src="https://img.shields.io/badge/runs-headless-4e5e8c">
  <img alt="MCP server" src="https://img.shields.io/badge/MCP-server-4e5e8c">
  <img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-strict-4e5e8c">
</p>

---

每条宣传视频都从零开始。同样的话要说一遍又一遍（「卡片弹得太厉害」「这里落得太早」），AI 这条改好了，下一条又犯同样的错。

MOGA 把视频当代码：一条视频是一份文本文档，渲染是纯函数，每个能力都是 Agent 能调用的操作。你说一句哪里不好，MOGA 就把它存成测试用例；你认可的界限会变成 lint 规则，之后的每条视频都要过。**代码有 lint，现在品味也有了。**

## 下载

**MOGA 0.3.0** 是桌面版正式发布的版本（[更新了什么](https://trymoga.app/changelog#v0.3.0)）。

| 平台              | 下载                                                                                                                     |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------ |
| macOS，Apple 芯片 | [MOGA-0.3.0-macos-aarch64.tar.gz](https://download.trymoga.app/v0.3.0/MOGA-0.3.0-macos-aarch64.tar.gz)（已签名、已公证） |
| macOS，Intel      | [MOGA-0.3.0-macos-x86_64.tar.gz](https://download.trymoga.app/v0.3.0/MOGA-0.3.0-macos-x86_64.tar.gz)（已签名、已公证）   |
| Windows x64       | [MOGA-0.3.0-windows-x86_64.zip](https://download.trymoga.app/v0.3.0/MOGA-0.3.0-windows-x86_64.zip)                       |
| Linux x64         | [MOGA-0.3.0-linux-x86_64.tar.gz](https://download.trymoga.app/v0.3.0/MOGA-0.3.0-linux-x86_64.tar.gz)                     |
| 浏览器            | [app.trymoga.app](https://app.trymoga.app)，不用安装                                                                     |

所有版本都在 [GitHub Releases](https://github.com/HumanHarness/MOGA/releases) 和 [trymoga.app](https://trymoga.app)。桌面版会自己更新。下载就能用，不需要邀请码，也不用排队。

## 功能，一个一个看

每个功能在 Studio 里的样子。

### 在对话里指挥 Agent

说一句想要什么（「加个 logo，标题弹进来」），Claude Code、Codex 或 DeepSeek 就加上图层和动效，每一步都列在回复里。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/workspace-zh-dark.webp">
  <img src="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/workspace-zh-light.webp" alt="" width="100%">
</picture>

### 圈出哪里不对

在画面上圈一块，或者点选一个图层。批注会带上图层、场景和具体的帧，Agent 拿到的是完整的上下文。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/circle-zh-dark.webp">
  <img src="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/circle-zh-light.webp" alt="" width="100%">
</picture>

### 好还是不好，一句话说原因

点赞或点踩，写一句原因。每一条都是你品味的一个例子。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/feedback-zh-dark.webp">
  <img src="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/feedback-zh-light.webp" alt="" width="100%">
</picture>

### 改动前后对比

留下一个改动之前，先并排看它前后差在哪。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/compare-zh-dark.webp">
  <img src="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/compare-zh-light.webp" alt="" width="100%">
</picture>

### 把感觉变成规则

「标题太小」变成一条你认可的界限（`Text size ≥ 40`），跟着工程存在 `lint/rules.json` 里。

### 之后每条视频都检查

这条规则会检查工程里的每个合成，指出哪一条违反了它。

### Agent 先自己审一遍

AI 审阅先找出问题（「logo 比标题低了 52 px」），在你看之前就改好。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/review-zh-dark.webp">
  <img src="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/review-zh-light.webp" alt="" width="100%">
</picture>

## Agent 做视频

Claude Code、Codex 或 DeepSeek 通过 CLI 或 MCP server 驱动 MOGA：找到你电脑上的素材、写合成、跑 lint、渲染 MP4，全程无头运行，不用拖时间线。

## 你只说一次哪里不好

带评价的意见（「卡片弹得太厉害，像玩具」）就是你品味的一个案例。Agent 随时能查到这些案例；你标过「不好」的元素原样回来，就是错误。你认可的界限写进 `lint/rules.json`，之后每条视频 `moga lint` 都会检查。[品味如何变成规则 →](https://github.com/HumanHarness/MOGA/blob/main/docs/taste.md)

## 为什么靠得住

- **视频是文档。** 合成是 TSX 文件，可复用的素材是 JSON；颜色、圆角、弹簧都是设计 token（M3 Expressive），视频不会偏离设计系统。
- **逐帧精确、无头运行。** 笔记本上和 CI 里渲染出来的每一帧都一样，不需要显示器和 GPU。
- **规则是你的，不是我们的。** `moga lint` 检查视频能不能照写的那样画出来（语法、缺素材、缺翻译），以及你定的规则。画面该长什么样，MOGA 不预设。
- **品味是量出来的。** 好和不好的标记都是回归用例：标过「不好」的东西原样回来，就是错误而不是见仁见智。仿一条参考片？`compare` 会告诉你每个元素比参考片早到还是晚到、落得稳不稳。
- **一个注册表，三个入口。** 每个操作在 `ops/registry.ts` 里带 JSON Schema，CLI、MCP server 和 Studio 的 HTTP API 都由它生成，人能做的 Agent 都能做。
- **多语言。** 一份合成出多种语言，每种语言对照自己的 golden 帧检查。

## 横向对比

按用途分成四类，和常用的软件一项一项比。按各家的文档、更新日志和公告整理，核对日期 2026-12-24。

✓ 支持 · ◐ 部分支持或有条件 · – 不支持，或公开资料里没找到

### 重度剪辑

|                              | Premiere 27.0                                                                                                                                    | 达芬奇 21.2                                                                                                                                                                      | MOGA                                         |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------- |
| 多轨剪辑、调色、混音一应俱全 | ✓                                                                                                                                                | ✓                                                                                                                                                                                | – 专注动效视频                               |
| 打开浏览器就能用，不用安装   | –                                                                                                                                                | –                                                                                                                                                                                | ✓ [app.trymoga.app](https://app.trymoga.app) |
| 在 Claude、ChatGPT 里直接用  | – [计划 2027 年](https://news.adobe.com/news/2026/11/adobe-transforms-creative-cloud-tools)                                                      | ◐ [Studio 版](https://www.cined.com/davinci-resolve-21-1-released-ai-assistant-integration-via-mcp-individual-hdr-trims-and-python-scripting-moves-to-studio/)，接本机的 AI 助手 | ✓ 加一个连接器                               |
| Agent 能改工程里的每一样     | ◐ [自带的助手](https://www.bottlerocketcontent.com/adobe-creative-agent-ai-assistant-premiere-after-effects-frame-io/)（测试版）能改素材和时间线 | ◐ 仅 Studio 版                                                                                                                                                                   | ✓ 每个操作都能调用                           |
| Agent 能看到自己做出的画面   | –                                                                                                                                                | ✓ [21.2 起](https://www.newsshooter.com/2026/11/04/blackmagic-design-davinci-resolve-21-2/)，Studio 版                                                                           | ✓ 任意一帧，或一次看多帧                     |
| 用节点图做特效               | –                                                                                                                                                | ✓ Fusion                                                                                                                                                                         | ✓ Agent 也能写                               |
| 工程是可 diff 的文本         | ◐ [压缩过的 XML](https://community.adobe.com/questions-729/premiere-pro-cc-project-file-prproj-no-longer-xml-1354826)，要先解压                  | –                                                                                                                                                                                | ✓ TSX 文件                                   |

### 重度特效

|                             | After Effects 27.0                                                                                                                                           | Caddis 1.1.3                                                                                                                          | MOGA                                         |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------- |
| 打开浏览器就能用，不用安装  | –                                                                                                                                                            | –                                                                                                                                     | ✓ [app.trymoga.app](https://app.trymoga.app) |
| 在 Claude、ChatGPT 里直接用 | – [计划 2027 年](https://news.adobe.com/news/2026/11/adobe-transforms-creative-cloud-tools)                                                                  | ◐ [MCP](https://docs.caddis.app/editor/agent-access)，接本机的 Agent                                                                  | ✓ 加一个连接器                               |
| Agent 能改工程里的每一样    | ◐ 要写脚本                                                                                                                                                   | ◐ [大部分](https://docs.caddis.app/editor/agent-access)，跟踪数据和单个路径点还不能改                                                 | ✓ 每个操作都能调用                           |
| Agent 能看到自己做出的画面  | ◐ [自带的助手](https://www.cined.com/adobe-after-effects-ai-assistant-enters-public-beta-whole-project-scope-expression-rigs-and-project-cleanup/)每次看单帧 | ✓ 任意一帧                                                                                                                            | ✓ 任意一帧，或一次看多帧                     |
| 用节点图做特效              | – 一层层叠图层                                                                                                                                               | ✓ [每个图层一张图](https://www.cgchannel.com/2026/08/new-motion-graphics-tool-caddis-puts-a-node-graph-in-every-layer/)，180 多个节点 | ✓ Agent 也能写                               |
| 预览实时渲染                | ◐ 缓存后才流畅                                                                                                                                               | ✓ GPU 绘制                                                                                                                            | ✓ GPU 绘制                                   |
| 工程是可 diff 的文本        | ◐ 可存 [XML 副本](https://helpx.adobe.com/after-effects/desktop/work-with-projects/after-effects-projects/projects.html)，默认是二进制                       | –                                                                                                                                     | ✓ TSX 文件                                   |

### 轻中度剪辑

|                                  | 剪映 / CapCut                                                                                                                       | ChatCut                                                                            | WeftCut 0.9.3                                                                                | MOGA                                         |
| -------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- | -------------------------------------------- |
| 打开浏览器就能用，不用安装       | ◐ 仅海外 CapCut                                                                                                                     | ✓                                                                                  | – 开源桌面软件                                                                               | ✓ [app.trymoga.app](https://app.trymoga.app) |
| 在 Claude、ChatGPT 里直接用      | ◐ [剪映的 MCP server](https://jianying.com/jianying-pc-mcp.md)、[CapCut 的 Codex 插件](https://www.capcut.com/tools/capcut-x-codex) | ◐ [MCP](https://chatcut.io/docs/external-agents-and-mcp)，接 Claude Code、Codex 等 | ◐ [MCP](https://github.com/WeftCut/WeftCut/blob/main/docs/mcp.md)，接本机的 Claude、Codex 等 | ✓ 加一个连接器                               |
| Agent 能改工程里的每一样         | ◐ 把任务交给它自己的助手做                                                                                                          | ◐ 时间线、字幕和动效                                                               | ✓ 每个剪辑操作                                                                               | ✓ 每个操作都能调用                           |
| Agent 能看到自己做出的画面       | –                                                                                                                                   | ◐ [自带的 Agent](https://chatcut.io/blog/best-video-editing-mcp-servers) 能看      | ✓ [任意时刻](https://github.com/WeftCut/WeftCut/blob/main/docs/mcp.md)                       | ✓ 任意一帧，或一次看多帧                     |
| 外观、动作、文字内容都能打关键帧 | ◐ 部分属性                                                                                                                          | ◐ [仅桌面版](https://chatcut.io/apps/keyframe-animation-video)，文字内容不行       | ◐ [文字内容不行](https://github.com/WeftCut/WeftCut/blob/main/docs/data-model.md)            | ✓                                            |
| 工程是可 diff 的文本             | ◐ JSON 草稿，[剪映已加密](https://voyager.so/blog/capcut-mcp)                                                                       | –                                                                                  | ✓ [JSON](https://github.com/WeftCut/WeftCut/blob/main/docs/data-model.md)                    | ✓ TSX 文件                                   |

### 轻度和自动化剪辑

|                                  | OpusClip                                                                   | Descript                                                                                                             | MOGA                                         |
| -------------------------------- | -------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- | -------------------------------------------- |
| 擅长                             | 长视频切短片                                                               | 改文字稿剪口播                                                                                                       | 动效视频                                     |
| 打开浏览器就能用，不用安装       | ✓                                                                          | ✓                                                                                                                    | ✓ [app.trymoga.app](https://app.trymoga.app) |
| 在 Claude、ChatGPT 里直接用      | ✓ [MCP](https://www.opus.pro/mcp)                                          | ✓ [MCP](https://help.descript.com/api-and-mcp/mcp)                                                                   | ✓ 加一个连接器                               |
| Agent 能改工程里的每一样         | ◐ 切片、字幕、画幅和发布                                                   | ◐ 交给它自己的助手 Underlord                                                                                         | ✓ 每个操作都能调用                           |
| Agent 能看到自己做出的画面       | – [官方写明看不到](https://www.opus.pro/blog/opusclip-mcp-tools-reference) | –                                                                                                                    | ✓ 任意一帧，或一次看多帧                     |
| 外观、动作、文字内容都能打关键帧 | –                                                                          | ◐ [位置、大小、旋转、裁剪、不透明度](https://help.descript.com/effects-animations-transitions/animate-visual-layers) | ✓                                            |
| 工程是可 diff 的文本             | ◐ 单个片段的剪辑是 JSON                                                    | –                                                                                                                    | ✓ TSX 文件                                   |

发现哪格写错或过时了，欢迎[开 issue](https://github.com/HumanHarness/MOGA/issues/new)。

## Studio

Studio 是人看片和评判的地方。播放视频，在画面上点选或圈出你说的东西（附近的元素一按就能加进来），定好它的时间段，说「好」或「不好」并写一句为什么。和 Agent 聊你正在看的东西：`@` 合成、元素、素材，`/mark`、`/fix-notes`。桌面版用 [NSH](https://nsh.dev) 原生实现，只有预览是 WebView，而它就是渲染用的舞台页，所以看到的就是渲染出来的。

### 工作区

左边和 Agent 对话，中间是预览，预览旁边一列是打开的标签和当前合成的元素。没有时间线面板：选元素、选时间都在预览上完成。「历史」在预览顶栏，需要时再打开。Agent 一次回复改了什么，都在对话里等你点头。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/workspace-zh-dark.webp">
  <img src="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/workspace-zh-light.webp" alt="工作区" width="100%">
</picture>

### 从这里开始

新对话里给出几个起点：一个网页、你自己的素材、一支参考视频、样例工程或新手引导。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/starters-zh-dark.webp">
  <img src="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/starters-zh-light.webp" alt="从这里开始" width="100%">
</picture>

### 所有对话

工程里的所有对话，可以搜索，看得到每个在做什么。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/sessions-zh-dark.webp">
  <img src="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/sessions-zh-light.webp" alt="所有对话" width="100%">
</picture>

### @ 任何东西

打 @ 就能带上画面里的东西、打开的标签、反馈、素材、代码或技能，每个都变成一个标签发出去。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/mention-zh-dark.webp">
  <img src="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/mention-zh-light.webp" alt="@ 任何东西" width="100%">
</picture>

### 合成里的元素，竖着排

预览旁边的标签列下面，按出场顺序列出当前合成自己的元素，每个带着它的类型图标和颜色。停在一行上，预览里就框出它；按一下就选中它，和在画面上点一样；嵌套合成可以单独开一个标签。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/elements-zh-dark.webp">
  <img src="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/elements-zh-light.webp" alt="合成里的元素" width="100%">
</picture>

### 在画面上选中组件

在预览上点一下就选中组件：它的位置、它的时间段、画面上挨着它的元素、能做的操作。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/pick-zh-dark.webp">
  <img src="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/pick-zh-light.webp" alt="在画面上选中组件" width="100%">
</picture>

### 圈出一块

在画面上拖一个框，说的就是这一块。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/circle-zh-dark.webp">
  <img src="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/circle-zh-light.webp" alt="圈出一块" width="100%">
</picture>

### 好或不好，加一句为什么

说「不好」会变成每次 lint 都会跑的反例，说「好」会变成可复用的正例。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/feedback-zh-dark.webp">
  <img src="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/feedback-zh-light.webp" alt="好或不好，加一句为什么" width="100%">
</picture>

### 只看它

把选中的组件单独拿出来看，不受画面其他部分干扰。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/solo-zh-dark.webp">
  <img src="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/solo-zh-light.webp" alt="只看它" width="100%">
</picture>

### 播放条上的批注

每条批注和好/坏标记都是播放条上的一个刻度，颜色区分种类；点一下就跳到那里，打开它的卡片。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/comments-timeline-zh-dark.webp">
  <img src="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/comments-timeline-zh-light.webp" alt="播放条上的批注" width="100%">
</picture>

### 画幅和帧率

横屏、竖屏、方形或 4K，任意帧率，撤回就能改回来。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/format-zh-dark.webp">
  <img src="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/format-zh-light.webp" alt="画幅和帧率" width="100%">
</picture>

### 逐项同意或退回

退回一处改动并写原因，Agent 照着这条反馈重改，其他保持不变。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/review-zh-dark.webp">
  <img src="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/review-zh-light.webp" alt="逐项同意或退回" width="100%">
</picture>

### 对比改动前后

并排对比，同一时刻或按入场对齐，看整个画面或只看它。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/compare-zh-dark.webp">
  <img src="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/compare-zh-light.webp" alt="对比改动前后" width="100%">
</picture>

### 对比一整步

从历史里打开 agent 的一整步改动：前后两个版本完整播放，各按各的时长。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/compare-step-zh-dark.webp">
  <img src="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/compare-step-zh-light.webp" alt="对比一整步" width="100%">
</picture>

### 素材市场

和 [trymoga.app/market](https://trymoga.app/market) 一样的素材市场：工程、素材包、组件、技能、调色风格、设计令牌、规则、图片、视频、音乐和音效。先预览，再一键导入；工程直接在新窗口打开，自己的工程或素材也能从这里发布。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/market-zh-dark.webp">
  <img src="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/market-zh-light.webp" alt="素材市场" width="100%">
</picture>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/market-projects-zh-dark.webp">
  <img src="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/market-projects-zh-light.webp" alt="素材市场里的工程" width="100%">
</picture>

### 素材库

合成、素材、参考视频和技能，带着各自的好坏标记，跨所有工程。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/library-zh-dark.webp">
  <img src="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/library-zh-light.webp" alt="素材库" width="100%">
</picture>

### 媒体

导入工程的视频、图片、音频、字幕和代码。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/library-media-zh-dark.webp">
  <img src="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/library-media-zh-light.webp" alt="媒体" width="100%">
</picture>

#### 对比 Log 还原前后的色彩

首次导入视频时，如果 Studio 识别出相机元数据，通知会显示文件名和自动套用的预设。多条视频自动套用预设时，Studio 会合并通知。你可以在素材库里查看每个文件的预设。

1. 在素材库中打开视频或图片。如果是视频，暂停在想对比的那一帧。
2. 素材已套用预设时，按住预览上方的「按住看原片」，查看原始色彩。
3. 松开按钮，画面就会恢复。对比只影响当前预览，合成、渲染和导出仍使用原预设。

如果只想调整一个镜头，在合成中选中视频或图片图层，打开图层属性或节点图里的 **Log 色彩解读**。**Log 预设**默认**继承素材**。你可以单独选择其他预设，或关闭**启用 Log 还原**。要让画面从原片逐渐过渡到还原后的色彩，给**还原强度 (%)** 添加从 0 到 100 的关键帧。预设和开关在关键帧处切换。这些调整会随合成一起导出。

如果想清除素材预设，让继承该预设的图层都恢复原始色彩，请在导入通知或调色板菜单里选择**使用原始色彩**。在接下来的通知里选择**恢复预设**即可撤销。如果通知已消失，可以打开预览上方的 **Log 色彩解读**，或在素材库中右键点击文件，重新选择预设。

对于图片和未识别出预设的视频，请按拍摄设置同时核对**曲线和色域**。例如，Sony S-Log3 可搭配 S-Gamut3 或 S-Gamut3.Cine。如果素材在导入前已做过 Log 还原，请保留**使用原始色彩**，避免重复转换。再次导入同一素材会保留你的选择。

自动识别支持 ARRI 和 Fujifilm MXF 中的部分相机元数据，以及 Sony MP4、MOV 或 M4V 中的 S-Log3 元数据。按路径导入时，请把 Sony 的 XML 和视频放在同一目录，例如 `C0765M01.XML` 和 `C0765.MP4`。

没有这类元数据、但黑位抬高且色彩偏灰的视频，导入后会提示「看起来像 Log 素材」。点**选择曲线**会打开曲线列表，文件写明了相机厂商时，该厂商的曲线排在前面。选定之前不会套用任何预设。`moga colour_hint media/clip.mp4` 会给出同样的判断和依据。

在工程目录运行第一条命令可套用 Sony S-Log3 / S-Gamut3.Cine，运行第二条可清除预设。请把 `media/clip.mp4` 换成你的素材路径，并按拍摄设置选择[预设 ID](core/colour-interpretations.json)。

```sh
moga interpret_media media/clip.mp4 slog3-sgamut3cine
moga interpret_media --input '{"media":"media/clip.mp4","colour":null}'
```

### 历史

每次改动都是一个版本：谁改的、改了什么，可以对比、恢复或回到它之前。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/history-zh-dark.webp">
  <img src="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/history-zh-light.webp" alt="历史" width="100%">
</picture>

### 工程

在这个窗口里切换工程，同步盘里的工程不用先打开就会列出来。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/projects-zh-dark.webp">
  <img src="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/projects-zh-light.webp" alt="工程" width="100%">
</picture>

### 外观

浅色或深色，M3 Expressive 主题色和三种配色方式。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/settings-zh-dark.webp">
  <img src="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/settings-zh-light.webp" alt="外观" width="100%">
</picture>

### 语言和更新

界面用英文或中文（或跟随设备）、预览语言、新手引导和版本更新。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/settings-general-zh-dark.webp">
  <img src="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/settings-general-zh-light.webp" alt="语言和更新" width="100%">
</picture>

### Agent

Claude Code 和 Codex 用你自己的订阅，DeepSeek 用 OpenCode Go 的 API key。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/settings-agent-zh-dark.webp">
  <img src="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/settings-agent-zh-light.webp" alt="Agent" width="100%">
</picture>

### 模型

选的是模型而不是产品：Claude Code 和 Codex 按你的登录方式列出，每个填了 key 的服务列出它的全部模型。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/models-zh-dark.webp">
  <img src="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/models-zh-light.webp" alt="模型" width="100%">
</picture>

### 快捷键

所有快捷键，每个都能改成自己的。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/settings-keys-zh-dark.webp">
  <img src="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/settings-keys-zh-light.webp" alt="快捷键" width="100%">
</picture>

### 面板

显示、隐藏和摆放面板，同名的插件面板会替换自带的。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/settings-panels-zh-dark.webp">
  <img src="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/settings-panels-zh-light.webp" alt="面板" width="100%">
</picture>

### 诊断

每个操作和 agent 步骤都有日志；出错时带一个编号，一键导出日志附到问题报告里。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/diagnostics-zh-dark.webp">
  <img src="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/diagnostics-zh-light.webp" alt="诊断" width="100%">
</picture>

### 新手引导

6 个小任务：指针先在真的 Studio 里做一遍，再轮到你。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/guide-zh-dark.webp">
  <img src="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/guide-zh-light.webp" alt="新手引导" width="100%">
</picture>

## 快速开始

```bash
pnpm install
pnpm studio:web && pnpm serve     # 浏览器里的 Studio，打开它打印的地址（需要 NSH：scripts/dev-tools.sh，见 docs/dev-setup.md）
pnpm studio                       # 原生桌面 Studio（先跑 pnpm serve）
```

在任意 MOGA 项目目录里：

```bash
moga help                          # 列出所有操作
moga lint teaser                   # 编译器拒绝的写法、缺失的文件、你自己的规则
moga add-note --composition teaser --t 6.4 --element cta --verdict bad --text "按钮按下太快，晚半拍"
moga cases                         # 列出标过好和不好的地方
moga still teaser 4.4              # 无头渲染一帧
moga render teaser                 # MP4
moga ci                            # 每个 composition：lint + golden 帧比对 + contact sheet
```

### 在 DeepSeek Harness、Claude Code 或 Codex 里用

在 DeepSeek Harness 里打开「插件 → 添加插件」，填 `moga-studio`（或者运行 `npx @deepseek-ai/dsh plugin --profile web add moga-studio`），然后新建会话，说想做什么片子。

在 Claude Code 里，从 npm 加一次就行，不用克隆仓库：

```bash
claude mcp add moga -s user -- npx -y moga-studio@latest mcp
```

Codex 或其他 MCP 客户端，命令同样是 `npx -y moga-studio@latest mcp`（`@latest` 让 npx 每次启动时取最新版的 MOGA，而不是一直用第一次缓存的那份）。MOGA 的引擎 `moga-gpu` 随包一起安装，支持 macOS、Windows x64 和 Linux x64（从源码运行时用 `cargo build --release --manifest-path engine/Cargo.toml` 编译）。渲染还需要 `PATH` 里的 ffmpeg；`npx -y moga-studio doctor` 会检查这两样，缺了会给出安装命令。详见 [npm 包页面](https://www.npmjs.com/package/moga-studio)。

服务器默认只列出 agent 几乎每一步都要用的工具（`search`、`lookup`、`look`、`lint`、`describe`、`inbox`、`trail`、`get_composition`、`timeline`、`element_params`、`put_composition`），合成本身是 TSX 文件，agent 用自己的文件工具改它；另加两个：`load_tools` 按类别列出其余工具的名字，`run` 按名字调用其中任意一个。这样 agent 上下文里的工具定义只占几千 token，而不是几万。如需把每个操作都列成单独的工具，设置 `MOGA_MCP_TOOLS=all`。

在本仓库里开发时，仓库根的 `.mcp.json` 已配置 `moga mcp`，Claude Code 打开仓库即可用。要在任何文件夹里用你的这份代码：`claude mcp add moga -s user -- node <仓库路径>/cli/moga.ts mcp`。

一个 server 可以在所有工程之间切换：`use_project`、`open_project`、`new_project`，再用 `import_file` 把电脑上的文件导进来。渲染出的帧以图片返回，Agent 看得见自己做了什么。

也可以用 Docker 跑，引擎和 ffmpeg 都已装好（第一次构建会编译引擎）：

```bash
docker build -t moga https://github.com/HumanHarness/MOGA.git
claude mcp add moga -s user -- docker run -i --rm -v moga-projects:/root/.moga moga
```

MOGA 已收录在 Glama，可以在那里浏览它的工具、查看质量评分：

<a href="https://glama.ai/mcp/servers/HumanHarness/MOGA"><img width="380" height="200" src="https://glama.ai/mcp/servers/HumanHarness/MOGA/badges/card.svg" alt="MOGA MCP server on Glama" /></a>

## 项目结构

```
moga.json                 { name, tokens }
TASTE.md                  项目的风格、动效预设和学到的规则
components/<tag>/         你自己的元素，合成里按名字使用
compositions/<name>.tsx   TSX 格式的合成：元素、时间和关键帧（JSON 工程在 MOGA 打开时自动转换）
library/                  标记过的例子：好的拿来复用，不好的当回归用例
golden/                   CI 的基准帧
```

## 代码结构

按公理设计分层（`design/axioms.json`，矩阵见 [docs/design.md](https://github.com/HumanHarness/MOGA/blob/main/docs/design.md)），每层只能依赖更低层，`pnpm lint` 检查。

| 层  | DP           | 路径                                                                                         |
| --- | ------------ | -------------------------------------------------------------------------------------------- |
| 1   | 场景文档模型 | `core/core.ts`, `ops/project.ts`, `ops/library.ts`（案例和模板）, `tokens/`, `packages/m3e/` |
| 2   | 确定性舞台   | `engine/`, `runtime/engine-stage.ts`, `ops/stage-server.ts`                                  |
| 3   | 规则集       | `core/lint.ts`（数据级）                                                                     |
| 4   | 无头渲染     | `ops/render.ts`                                                                              |
| 5   | 验证         | `ops/verify.ts`（lint 汇总、golden 帧、报告）                                                |
| 5   | 对话         | `agent/`（Claude Code / Codex / DeepSeek 引擎），`skills/`                                   |
| 6   | 操作入口     | `ops/registry.ts`, `ops/context.ts`, `cli/`, `mcp/`, `server/`                               |
| 7   | 评审         | `studio/`（NSH：桌面 App，`pnpm studio:web` 打出浏览器版）                                   |

工具：`scripts/design-lint.ts`（设计 lint），`test/`（快测、渲染测试、无头 Studio），`docs/decisions/`（选型记录）。

```bash
pnpm check:fast   # GitHub CI 跑的：格式、lint（含设计 lint）、类型、快测
pnpm check        # 推送前也运行受变更影响的渲染测试、场景 CI、UI 预算、80 步 fuzz 和海报压力场景
pnpm ui:check     # 单独复跑 UI 预算、固定种子的 400 步 fuzz 和海报压力场景，需要 NSH 与 FFmpeg
```

## 社区

- Discord：[discord.gg/RVgbsjwgs9](https://discord.gg/RVgbsjwgs9)
- X：[@DoodleBear_Kuma](https://x.com/DoodleBear_Kuma)
- B 站：[space.bilibili.com/12236936](https://space.bilibili.com/12236936)
- QQ 群：768722529

## 许可

[MIT](https://github.com/HumanHarness/MOGA/blob/main/LICENSE)。由 [HumanHarness](https://github.com/humanharness) 出品。
