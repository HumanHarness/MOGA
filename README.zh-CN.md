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
  <a href="#下载"><b>下载 0.1.0</b></a> ·
  <a href="https://app.trymoga.app">在浏览器里试用</a> ·
  <a href="#快速开始">快速开始</a> ·
  <a href="#在-claude-code-或-codex-里用">MCP</a> ·
  <a href="https://github.com/HumanHarness/MOGA/blob/main/docs/taste.md">品味如何变成规则</a> ·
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

MOGA 把视频当代码：一条视频是一份 JSON 文档，渲染是纯函数，每个能力都是 Agent 能调用的操作。你说一句哪里不好，MOGA 就把它存成测试用例、提炼成 lint 规则，之后的每条视频都要过这条规则。**代码有 lint，现在品味也有了。**

## 下载

**MOGA 0.1.0** 是第一个版本（[更新了什么](https://trymoga.app/changelog#v0.1.0)）。

| 平台              | 下载                                                                                                                     |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------ |
| macOS，Apple 芯片 | [MOGA-0.1.0-macos-aarch64.tar.gz](https://download.trymoga.app/v0.1.0/MOGA-0.1.0-macos-aarch64.tar.gz)（已签名、已公证） |
| macOS，Intel      | [MOGA-0.1.0-macos-x86_64.tar.gz](https://download.trymoga.app/v0.1.0/MOGA-0.1.0-macos-x86_64.tar.gz)（已签名、已公证）   |
| Windows x64       | [MOGA-0.1.0-windows-x86_64.zip](https://download.trymoga.app/v0.1.0/MOGA-0.1.0-windows-x86_64.zip)                       |
| Linux x64         | [MOGA-0.1.0-linux-x86_64.tar.gz](https://download.trymoga.app/v0.1.0/MOGA-0.1.0-linux-x86_64.tar.gz)                     |
| 浏览器            | [app.trymoga.app](https://app.trymoga.app)，不用安装                                                                     |

所有版本都在 [GitHub Releases](https://github.com/HumanHarness/MOGA/releases) 和 [trymoga.app](https://trymoga.app)。桌面版会自己更新。公测期间打开 app 要输入邀请码；没有邀请码，可以在锁屏上或 [trymoga.app](https://trymoga.app) 加入候补名单。

## 功能，一个一个看

每个功能先用一段动画示意；展开「真实界面」看它在 app 里的样子。

### 在对话里指挥 Agent

![在对话里指挥 Agent](https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/features/chat-zh.webp)

说一句想要什么（「加个 logo，标题弹进来」），Claude Code、Codex 或 DeepSeek 就加上图层和动效，每一步都列在回复里。

<details><summary>真实界面</summary>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/workspace-zh-dark.webp">
  <img src="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/workspace-zh-light.webp" alt="" width="100%">
</picture>

</details>

### 圈出哪里不对

![圈出哪里不对](https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/features/circle-zh.webp)

在画面上圈一块，或者点选一个图层。批注会带上图层、场景和具体的帧，Agent 拿到的是完整的上下文。

<details><summary>真实界面</summary>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/circle-zh-dark.webp">
  <img src="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/circle-zh-light.webp" alt="" width="100%">
</picture>

</details>

### 好还是不好，一句话说原因

![好还是不好，一句话说原因](https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/features/feedback-zh.webp)

点赞或点踩，写一句原因，按你自己的维度打分、打标签。每一条都是你品味的一个例子。

<details><summary>真实界面</summary>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/feedback-zh-dark.webp">
  <img src="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/feedback-zh-light.webp" alt="" width="100%">
</picture>

</details>

### 改动前后对比

![改动前后对比](https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/features/compare-zh.webp)

留下一个改动之前，先并排看它前后差在哪。

<details><summary>真实界面</summary>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/compare-zh-dark.webp">
  <img src="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/compare-zh-light.webp" alt="" width="100%">
</picture>

</details>

### 把感觉变成规则

![把感觉变成规则](https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/features/rule-zh.webp)

一句「不好」变成一条量出来的界限（`enter.overshoot ≤ 0.055`），写进 `TASTE.md`。

### 之后每条视频都检查

![之后每条视频都检查](https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/features/lint-zh.webp)

这条规则会检查工程里的每个合成，指出哪一条违反了它。

### Agent 先自己审一遍

![Agent 先自己审一遍](https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/features/review-zh.webp)

AI 审阅先找出问题（「logo 比标题低了 52 px」），在你看之前就改好。

<details><summary>真实界面</summary>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/review-zh-dark.webp">
  <img src="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/review-zh-light.webp" alt="" width="100%">
</picture>

</details>

## Agent 做视频

Claude Code、Codex 或 DeepSeek 通过 CLI 或 MCP server 驱动 MOGA：找到你电脑上的素材、写合成、跑 lint、渲染 MP4，全程无头运行，不用拖时间线。

## 你只说一次哪里不好

带评价的意见（「卡片弹得太厉害，像玩具」）就是你品味的一个案例。`distill` 量出这些案例的特征，提出规则（`enter.overshoot ≤ 0.055`），你接受后写进 `TASTE.md`。之后每条视频 `moga lint` 都会检查它，改动把它弄坏了 `moga ci` 就判失败。[品味如何变成规则 →](https://github.com/HumanHarness/MOGA/blob/main/docs/taste.md)

## 做出来的样子

![MOGA 用实拍素材和配乐渲染的宣传片开场](https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/opener-zh.webp)

这段宣传片开场由 Agent 用 MOGA 从头做到尾：实拍素材、按拍剪的配乐、M3 Expressive 的字体和动效，没有人手调过一个关键帧。换一组素材，镜头和节奏原样保留。

## 为什么靠得住

- **视频是文档。** 合成和素材都是 JSON 文件；颜色、圆角、弹簧都是设计 token（M3 Expressive），视频不会偏离设计系统。
- **逐帧精确、无头运行。** 笔记本上和 CI 里渲染出来的每一帧都一样，不需要显示器和 GPU。
- **给动效的 lint。** 数据级和渲染级规则逐帧检查，浅色深色都查：太快、没站稳、字太小、出安全区、对比度不足、布局重叠、指针没点中按钮。
- **品味是量出来的。** 好和不好的标记都是回归用例：标过「不好」的东西原样回来，就是错误而不是见仁见智。仿一条参考片？`compare` 会告诉你每个元素比参考片早到还是晚到、落得稳不稳。
- **一个注册表，三个入口。** 每个操作在 `ops/registry.ts` 里带 JSON Schema，CLI、MCP server 和 Studio 的 HTTP API 都由它生成，人能做的 Agent 都能做。
- **多语言。** 一份合成出多种语言，每种语言对照自己的 golden 帧检查。

## Studio

Studio 是人看片和评判的地方。播放视频，在画面上点选或圈出你说的东西（附近的元素一按就能加进来），定好它的时间段，说「好」或「不好」并写一句为什么。和 Agent 聊你正在看的东西：`@` 合成、元素、素材，`/mark`、`/fix-notes`。桌面版用 [NSH](https://nsh.dev) 原生实现，只有预览是 WebView，而它就是渲染用的舞台页，所以看到的就是渲染出来的。

### 工作区

左边和 Agent 对话，中间是预览，预览旁边一列是打开的标签和当前合成的元素。没有时间线面板：选元素、选时间都在预览上完成。「历史」（反馈和改动）需要时再打开。Agent 一次回复改了什么，都在对话里等你点头。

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

说「不好」会变成每次 lint 都会跑的反例，说「好」会变成可复用的正例，还能按评价维度打分。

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

每条批注和好/坏标记都是播放条上的一个刻度，颜色区分种类；点一下就跳到那里，并在「历史」里展开。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/comments-timeline-zh-dark.webp">
  <img src="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/comments-timeline-zh-light.webp" alt="播放条上的批注" width="100%">
</picture>

### 素材单独开标签

把素材在合成旁边单独打开，单独播放。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/asset-tab-zh-dark.webp">
  <img src="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/asset-tab-zh-light.webp" alt="素材单独开标签" width="100%">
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

### 滑杆和叠影

拖一条线划过两个版本，或者把旧的叠在新的上面看。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/compare-wipe-zh-dark.webp">
  <img src="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/compare-wipe-zh-light.webp" alt="滑杆和叠影" width="100%">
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

导入工程的视频、图片、音频、字幕、代码和网站。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/library-media-zh-dark.webp">
  <img src="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/library-media-zh-light.webp" alt="媒体" width="100%">
</picture>

### 反馈

所有批注和好坏标记在一个列表里：搜索、筛选、标为已处理，或把反例变成 lint 规则。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/comments-zh-dark.webp">
  <img src="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/comments-zh-light.webp" alt="反馈" width="100%">
</picture>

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

### 评价维度

每条好坏标记打分用的维度，整个素材库共用。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/settings-rating-zh-dark.webp">
  <img src="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/settings-rating-zh-light.webp" alt="评价维度" width="100%">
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
pnpm studio:web && pnpm serve     # 浏览器里的 Studio → http://127.0.0.1:8790/（需要 NSH）
pnpm studio                       # 原生桌面 Studio（先跑 pnpm serve）
```

在任意 MOGA 项目目录里：

```bash
moga help                          # 列出所有操作
moga lint teaser                   # 场景 lint（数据级 + 渲染级，浅色 + 深色）
moga add-note --composition teaser --t 6.4 --element cta --verdict bad --text "按钮按下太快，晚半拍"
moga distill                       # 从好坏意见里提炼规则
moga still teaser 4.4 --theme dark # 无头渲染一帧
moga render teaser                 # MP4
moga ci                            # 每个 composition：lint + golden 帧比对 + contact sheet
```

### 在 Claude Code 或 Codex 里用

从 npm 加一次就行，不用克隆仓库：

```bash
claude mcp add moga -s user -- npx -y @botharness/moga mcp
```

Codex 或其他 MCP 客户端，命令同样是 `npx -y @botharness/moga mcp`。渲染需要 Playwright 的 Chromium（运行一次 `npx -y playwright@1.65.0 install chromium`）和 `PATH` 里的 ffmpeg；`npx -y @botharness/moga doctor` 会检查这两样，并给出缺的那个的安装命令（`--fix` 会自动下载 Chromium）。详见 [npm 包页面](https://www.npmjs.com/package/moga)。

服务器默认只列出 agent 几乎每一步都要用的 8 个工具（`get_composition`、`timeline`、`trail`、`edit_elements`、`patch_composition`、`look`、`search`、`describe`），另加两个：`load_tools` 按类别列出其余工具的名字，`run` 按名字调用其中任意一个。这样 agent 上下文里的工具定义只占几千 token，而不是几万。如需把每个操作都列成单独的工具，设置 `MOGA_MCP_TOOLS=all`。

在本仓库里开发时，仓库根的 `.mcp.json` 已配置 `moga mcp`，Claude Code 打开仓库即可用。要在任何文件夹里用你的这份代码：`claude mcp add moga -s user -- node <仓库路径>/cli/moga.ts mcp`。

一个 server 可以在所有工程之间切换：`use_project`、`open_project`、`new_project`，再用 `import_file` 把电脑上的文件导进来。渲染出的帧以图片返回，Agent 看得见自己做了什么。

也可以用 Docker 跑，Chromium 和 ffmpeg 都已装好：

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
assets/<name>.json        可复用元素：type、props、动效、preview
compositions/<name>.json  时间线：scenes → layers（"use": "<asset>"）→ 动效；notes
library/                  标记过的例子：好的拿来复用，不好的当回归用例
golden/                   CI 的基准帧
```

## 代码结构

按公理设计分层（`design/axioms.json`，矩阵见 [docs/design.md](https://github.com/HumanHarness/MOGA/blob/main/docs/design.md)），每层只能依赖更低层，`pnpm lint` 检查。

| 层  | DP           | 路径                                                                                         |
| --- | ------------ | -------------------------------------------------------------------------------------------- |
| 1   | 场景文档模型 | `core/core.ts`, `ops/project.ts`, `ops/library.ts`（案例和模板）, `tokens/`, `packages/m3e/` |
| 2   | 确定性舞台   | `runtime/stage.html`, `runtime/runtime.ts`, `ops/stage-server.ts`                            |
| 3   | 规则集       | `core/lint.ts`（数据级）, `runtime/inspect.ts`（渲染级，检查时才注入）                       |
| 4   | 无头渲染     | `ops/render.ts`                                                                              |
| 5   | 验证         | `ops/verify.ts`（lint 汇总、golden 帧、报告）                                                |
| 5   | 对话         | `agent/`（Claude Code / Codex / DeepSeek 引擎），`skills/`                                   |
| 6   | 操作入口     | `ops/registry.ts`, `ops/context.ts`, `cli/`, `mcp/`, `server/`                               |
| 7   | 评审         | `studio/`（NSH：桌面 App，`pnpm studio:web` 打出浏览器版）                                   |

工具：`scripts/design-lint.ts`（设计 lint），`test/`（快测、渲染测试、无头 Studio），`docs/decisions/`（选型记录）。

```bash
pnpm check:fast   # GitHub CI 跑的：格式、lint（含设计 lint）、类型、快测
pnpm check        # push 前：再加渲染测试、场景 CI
```

## 社区

- Discord：[discord.gg/RVgbsjwgs9](https://discord.gg/RVgbsjwgs9)
- X：[@DoodleBear_Kuma](https://x.com/DoodleBear_Kuma)
- B 站：[space.bilibili.com/12236936](https://space.bilibili.com/12236936)
- QQ 群：768722529

## 许可

[MIT](https://github.com/HumanHarness/MOGA/blob/main/LICENSE)。由 [HumanHarness](https://github.com/humanharness) 出品。
