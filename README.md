<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/banner-dark.png">
    <img alt="MOGA. Human taste, turned into lint. Agents make the motion graphics. You just say what's off." src="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/banner-light.png" width="100%">
  </picture>
</p>

<p align="center">
  <b>Make Motion Graphics Easy to Adjust.</b><br>
  You don't need complex. You just need human taste, and good human feedback that gives agents all the context.
</p>

<p align="center">
  <a href="#download"><b>Download 0.1.0</b></a> ·
  <a href="https://app.trymoga.app">Try it in your browser</a> ·
  <a href="#quick-start">Quick start</a> ·
  <a href="#use-it-from-claude-code-or-codex">MCP</a> ·
  <a href="https://github.com/HumanHarness/MOGA/blob/main/docs/taste.md">How taste works</a> ·
  <a href="#community">Community</a> ·
  <a href="https://github.com/HumanHarness/MOGA/blob/main/README.zh-CN.md">中文</a>
</p>

<p align="center">
  <a href="https://github.com/HumanHarness/MOGA/blob/main/LICENSE"><img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-4e5e8c"></a>
  <img alt="Runs headless" src="https://img.shields.io/badge/runs-headless-4e5e8c">
  <img alt="MCP server" src="https://img.shields.io/badge/MCP-server-4e5e8c">
  <img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-strict-4e5e8c">
</p>

---

Every marketing video starts from scratch. You explain the same things again ("the cards bounce too much", "that lands too early"), the agent fixes this one, and the next video makes the same mistake.

MOGA treats a video like code. A video is a JSON document, rendering is a pure function, and every capability is an operation an agent can call. When you say what's off, MOGA keeps it as a test case, turns it into a lint rule, and checks every later video against it. **Code has lint. Now taste does too.**

## Download

**MOGA 0.1.0** is the first release ([what it brings](https://trymoga.app/en/changelog#v0.1.0)).

| Platform             | Download                                                                                                                      |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| macOS, Apple silicon | [MOGA-0.1.0-macos-aarch64.tar.gz](https://download.trymoga.app/v0.1.0/MOGA-0.1.0-macos-aarch64.tar.gz) (signed and notarized) |
| macOS, Intel         | [MOGA-0.1.0-macos-x86_64.tar.gz](https://download.trymoga.app/v0.1.0/MOGA-0.1.0-macos-x86_64.tar.gz) (signed and notarized)   |
| Windows x64          | [MOGA-0.1.0-windows-x86_64.zip](https://download.trymoga.app/v0.1.0/MOGA-0.1.0-windows-x86_64.zip)                            |
| Linux x64            | [MOGA-0.1.0-linux-x86_64.tar.gz](https://download.trymoga.app/v0.1.0/MOGA-0.1.0-linux-x86_64.tar.gz)                          |
| Browser              | [app.trymoga.app](https://app.trymoga.app), nothing to install                                                                |

Every version is on [GitHub Releases](https://github.com/HumanHarness/MOGA/releases) and [trymoga.app](https://trymoga.app/en). The desktop app updates itself. During the beta the app opens with an invite code; without one, join the waitlist from its lock screen or at [trymoga.app](https://trymoga.app/en).

## Features, one by one

Each one as a motion sketch; open "In the real Studio" for the same thing as it looks in the app.

### Direct an agent in chat

<img src="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/features/chat-en.webp" alt="Direct an agent in chat" width="100%">

Say what you want ("add a logo, pop the title in"). Claude Code, Codex or DeepSeek adds the layers and motion, and every step shows in the reply.

<details><summary>In the real Studio</summary>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/workspace-en-dark.webp">
  <img src="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/workspace-en-light.webp" alt="" width="100%">
</picture>

</details>

### Circle what is off

<img src="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/features/circle-en.webp" alt="Circle what is off" width="100%">

Circle a region on the frame or pick a layer. The note knows the layer, the scene and the exact frame, so the agent gets the whole context.

<details><summary>In the real Studio</summary>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/circle-en-dark.webp">
  <img src="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/circle-en-light.webp" alt="" width="100%">
</picture>

</details>

### Good or bad, with one line of why

<img src="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/features/feedback-en.webp" alt="Good or bad, with one line of why" width="100%">

Thumbs up or down, a line of why, scores on your own dimensions and tags. Each one is a case of your taste.

<details><summary>In the real Studio</summary>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/feedback-en-dark.webp">
  <img src="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/feedback-en-light.webp" alt="" width="100%">
</picture>

</details>

### Compare before and after

<img src="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/features/compare-en.webp" alt="Compare before and after" width="100%">

See what a change did, side by side, before you keep it.

<details><summary>In the real Studio</summary>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/compare-en-dark.webp">
  <img src="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/compare-en-light.webp" alt="" width="100%">
</picture>

</details>

### Turn a feeling into a rule

<img src="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/features/rule-en.webp" alt="Turn a feeling into a rule" width="100%">

One "not good" becomes a measured bound (`enter.overshoot ≤ 0.055`) in `TASTE.md`.

<details><summary>In the real Studio</summary>

<img src="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/taste-en.gif" alt="" width="100%">

</details>

### Checked on every video after

<img src="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/features/lint-en.webp" alt="Checked on every video after" width="100%">

The rule lints every composition in the project and points at the one that breaks it.

<details><summary>In the real Studio</summary>

<img src="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/agents-en.gif" alt="" width="100%">

</details>

### The agent reviews its own work

<img src="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/features/review-en.webp" alt="The agent reviews its own work" width="100%">

An AI review finds what is off ("the logo sits 52 px below the title") and fixes it before you look.

<details><summary>In the real Studio</summary>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/review-en-dark.webp">
  <img src="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/review-en-light.webp" alt="" width="100%">
</picture>

</details>

## An agent makes the video

<p align="center"><img src="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/agents-en.gif" alt="Claude Code drives MOGA: find footage, import it, write the composition, lint, render" width="100%"></p>

Claude Code, Codex or DeepSeek drive MOGA through its CLI or MCP server. They find your footage, write the composition, lint it and render an MP4, all headless, with no timeline to drag.

## You say what's off, once

<p align="center"><img src="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/taste-en.gif" alt="A bad note becomes the rule calm-cards, and lint catches the same problem in another video" width="100%"></p>

A note with a verdict ("cards bounce too much, like a toy") is a case of your taste. `distill` measures the cases and proposes a rule (`enter.overshoot ≤ 0.055`), you accept it into `TASTE.md`, and from then on `moga lint` catches it in every video, and `moga ci` fails if a change breaks it. [How taste works →](https://github.com/HumanHarness/MOGA/blob/main/docs/taste.md)

## What it makes

<p align="center"><img src="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/opener-en.webp" alt="A promo opener rendered by MOGA from real footage and music" width="100%"></p>

This promo opener was made end to end by an agent with MOGA: real footage, music cut to the beat, M3 Expressive type and motion. Nobody touched a keyframe. Swap the footage and the same shots and timing carry over.

## Why it holds up

- **The video is a document.** Compositions and assets are JSON files. Colours, corners and springs are design tokens (M3 Expressive, from m3e-kit), so a video can't drift off its design system.
- **Frame-exact and headless.** Every frame renders the same way on a laptop or in CI, with no display and no GPU.
- **Lint for motion.** Data rules and render rules check every sampled frame, in light and dark: too fast, never settles, text too small, outside the safe area, low contrast, overlapping layout, a pointer that misses its button.
- **Taste is measured.** Good and bad marks are regression cases. A bad example that comes back unchanged is an error, not a judgement call. Copying a reference? `compare` reports when each element arrives and lands against it.
- **One registry, three surfaces.** Each operation has a JSON Schema in `ops/registry.ts`. The CLI, the MCP server and the Studio's HTTP API are all generated from it, so an agent can do anything a person can.
- **Multilingual.** One composition, many languages, each checked against its own golden frames.

## The Studio

The Studio is where a person watches and judges. Play the video, circle a part of a frame or select a stretch on the timeline, and say good or bad with one line of why. Talk to the agent about what you're looking at: `@` a scene, track or layer, `/review`, `/mark`, `/fix-notes`. The desktop app is native ([NSH](https://nsh.dev)); only the preview is a web view, and it is the render stage itself, so what you see is what renders.

### The workspace

Chat with the agent on the left; the preview and the timeline on the right. What the agent changed in a reply waits for your OK.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/workspace-en-dark.webp">
  <img src="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/workspace-en-light.webp" alt="The workspace" width="100%">
</picture>

### Ways to begin

A new conversation offers starting points: a web page, your own footage, a reference video, the sample project or the guided tour.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/starters-en-dark.webp">
  <img src="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/starters-en-light.webp" alt="Ways to begin" width="100%">
</picture>

### Every conversation

All conversations in the project, searchable, with what each one is doing.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/sessions-en-dark.webp">
  <img src="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/sessions-en-light.webp" alt="Every conversation" width="100%">
</picture>

### @ anything

Type @ to bring in what is on screen, open tabs, feedback, assets, code or skills; each goes along as a chip.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/mention-en-dark.webp">
  <img src="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/mention-en-light.webp" alt="@ anything" width="100%">
</picture>

### Pick an element on the frame

Click the preview to pick an element: its path, its stretch on the timeline and its actions.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/pick-en-dark.webp">
  <img src="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/pick-en-light.webp" alt="Pick an element on the frame" width="100%">
</picture>

### Circle a region

Drag a box on the frame to talk about exactly that part.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/circle-en-dark.webp">
  <img src="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/circle-en-light.webp" alt="Circle a region" width="100%">
</picture>

### Good or bad, with one line of why

A bad mark becomes a regression case lint runs every time; a good one becomes a reusable example. Score it on your rating dimensions.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/feedback-en-dark.webp">
  <img src="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/feedback-en-light.webp" alt="Good or bad, with one line of why" width="100%">
</picture>

### Look at one element alone

Solo the picked element to judge it without the rest of the frame.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/solo-en-dark.webp">
  <img src="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/solo-en-light.webp" alt="Look at one element alone" width="100%">
</picture>

### Comments on the timeline

Comments from people and the AI reviewer sit on their own lane; overlapping ones gather, and each opens on the frame it is about.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/comments-timeline-en-dark.webp">
  <img src="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/comments-timeline-en-light.webp" alt="Comments on the timeline" width="100%">
</picture>

### Assets on their own tab

Open an asset next to the composition and play it on its own.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/asset-tab-en-dark.webp">
  <img src="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/asset-tab-en-light.webp" alt="Assets on their own tab" width="100%">
</picture>

### Frame size and rate

Landscape, portrait, square or 4K, at any frame rate; undo puts it back.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/format-en-dark.webp">
  <img src="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/format-en-light.webp" alt="Frame size and rate" width="100%">
</picture>

### Accept or reject each change

Reject a change with a reason and the agent redoes it from that note; everything else stays.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/review-en-dark.webp">
  <img src="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/review-en-light.webp" alt="Accept or reject each change" width="100%">
</picture>

### Compare before and after

Side by side, at the same moment or aligned by entrance, the whole frame or the element alone.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/compare-en-dark.webp">
  <img src="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/compare-en-light.webp" alt="Compare before and after" width="100%">
</picture>

### Wipe and onion skin

Drag a line across both versions, or lay the old one over the new.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/compare-wipe-en-dark.webp">
  <img src="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/compare-wipe-en-light.webp" alt="Wipe and onion skin" width="100%">
</picture>

### Compare a whole step

From the history, a whole step of agent changes before and after: both versions whole, each at its own length, with where the changes lie marked on the timeline.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/compare-step-en-dark.webp">
  <img src="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/compare-step-en-light.webp" alt="Compare a whole step" width="100%">
</picture>

### Library

Compositions, assets, references and skills, with their good and bad marks, across every project.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/library-en-dark.webp">
  <img src="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/library-en-light.webp" alt="Library" width="100%">
</picture>

### Media

Video, pictures, audio, subtitles, code and websites brought into the project.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/library-media-en-dark.webp">
  <img src="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/library-media-en-light.webp" alt="Media" width="100%">
</picture>

### Feedback

Every comment and every good or bad mark in one list: search it, filter it, resolve it, or turn a bad example into a lint rule.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/comments-en-dark.webp">
  <img src="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/comments-en-light.webp" alt="Feedback" width="100%">
</picture>

### History

Every change is a version: who made it, what it touched, compare it, restore it, or go back to before it.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/history-en-dark.webp">
  <img src="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/history-en-light.webp" alt="History" width="100%">
</picture>

### Projects

Switch projects in this window; projects in synced folders show up without opening them first.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/projects-en-dark.webp">
  <img src="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/projects-en-light.webp" alt="Projects" width="100%">
</picture>

### Appearance

Light or dark, and an M3 Expressive theme colour in three styles.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/settings-en-dark.webp">
  <img src="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/settings-en-light.webp" alt="Appearance" width="100%">
</picture>

### Language and updates

MOGA Studio in English or Chinese (or following your device), the language of the preview, the onboarding and updates.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/settings-general-en-dark.webp">
  <img src="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/settings-general-en-light.webp" alt="Language and updates" width="100%">
</picture>

### Agents

Claude Code and Codex on your own subscription, DeepSeek on an OpenCode Go API key.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/settings-agent-en-dark.webp">
  <img src="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/settings-agent-en-light.webp" alt="Agents" width="100%">
</picture>

### Models

Pick a model, not a product: Claude Code's and Codex's by your login, and every model of each service you have a key for.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/models-en-dark.webp">
  <img src="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/models-en-light.webp" alt="Models" width="100%">
</picture>

### Shortcuts

Every shortcut, and your own keys for any of them.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/settings-keys-en-dark.webp">
  <img src="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/settings-keys-en-light.webp" alt="Shortcuts" width="100%">
</picture>

### Rating dimensions

The dimensions every good or bad mark is scored on, shared by the whole library.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/settings-rating-en-dark.webp">
  <img src="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/settings-rating-en-light.webp" alt="Rating dimensions" width="100%">
</picture>

### Panels

Show, hide and rearrange panels; a plugin panel with the same name replaces the built-in one.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/settings-panels-en-dark.webp">
  <img src="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/settings-panels-en-light.webp" alt="Panels" width="100%">
</picture>

### Diagnostics

Every operation and agent step is logged; errors carry a reference, and one button exports the logs for a bug report.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/diagnostics-en-dark.webp">
  <img src="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/diagnostics-en-light.webp" alt="Diagnostics" width="100%">
</picture>

### Onboarding

Six small tasks: the pointer does each one in the real Studio first, then it is your turn.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/guide-en-dark.webp">
  <img src="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/guide-en-light.webp" alt="Onboarding" width="100%">
</picture>

## Quick start

```bash
pnpm install
pnpm build && pnpm serve          # Studio at http://127.0.0.1:8790/
pnpm studio                       # the native desktop Studio (run pnpm serve first)
```

In any MOGA project folder:

```bash
moga help                          # every operation
moga lint teaser                   # scene lint: data and render rules, light and dark
moga add-note --composition teaser --t 6.4 --layer cta --verdict bad --text "the button presses too fast"
moga distill                       # propose rules from good and bad notes
moga still teaser 4.4 --theme dark # render one frame
moga render teaser                 # MP4
moga ci                            # lint, golden frames and contact sheets for every composition
```

### Use it from Claude Code or Codex

Add it once from npm, no clone needed:

```bash
claude mcp add moga -s user -- npx -y moga mcp
```

For Codex, or any other MCP client, the command is `npx -y moga mcp`. Rendering needs Playwright's Chromium (`npx -y playwright@1.63.0 install chromium`, once) and ffmpeg on your `PATH`; the first render says so if either is missing. The [package page](https://www.npmjs.com/package/moga) has the details.

Working in this repo, its `.mcp.json` already registers `moga mcp`, so Claude Code picks it up when you open it. To use your checkout in any folder: `claude mcp add moga -s user -- node <path-to-repo>/cli/moga.ts mcp`.

One server works across projects: `use_project`, `open_project` and `new_project` switch between them, and `import_file` brings files in from your computer. Rendered frames come back as images, so the agent sees what it made.

Or run it in Docker, with Chromium and ffmpeg included:

```bash
docker build -t moga https://github.com/HumanHarness/MOGA.git
claude mcp add moga -s user -- docker run -i --rm -v moga-projects:/root/.moga moga
```

MOGA is listed on Glama, where you can browse its tools and check its quality score:

<a href="https://glama.ai/mcp/servers/HumanHarness/MOGA"><img width="380" height="200" src="https://glama.ai/mcp/servers/HumanHarness/MOGA/badges/card.svg" alt="MOGA MCP server on Glama" /></a>

## Project layout

```
moga.json                 { name, tokens }
TASTE.md                  the project's look, motion presets and learned rules
assets/<name>.json        reusable elements: type, props, motion, preview
compositions/<name>.json  timeline: scenes → layers ("use": "<asset>") → motion; notes
library/                  marked examples: good ones to reuse, bad ones as regression cases
golden/                   reference frames for CI
```

## Contributing

MOGA is built with [axiomatic design](https://github.com/HumanHarness/MOGA/blob/main/docs/design.md): every feature starts as a functional requirement in `design/axioms.json`, and `pnpm lint` keeps the dependency matrix triangular. Each level may depend only on lower ones. Read [AGENTS.md](https://github.com/HumanHarness/MOGA/blob/main/AGENTS.md) before changing code; agents and people follow the same rules.

| Level | Design parameter     | Paths                                                                                                  |
| ----- | -------------------- | ------------------------------------------------------------------------------------------------------ |
| 1     | Scene document model | `core/core.ts`, `ops/project.ts`, `ops/library.ts` (cases and templates), `tokens/`, `vendor/m3e-kit/` |
| 2     | Deterministic stage  | `runtime/stage.html`, `runtime/runtime.ts`, `ops/stage-server.ts`                                      |
| 3     | Rule sets            | `core/lint.ts` (data), `runtime/inspect.ts` (render, injected only when checking)                      |
| 4     | Headless render      | `ops/render.ts`                                                                                        |
| 5     | Verification         | `ops/verify.ts` (lint summary, golden frames, reports)                                                 |
| 5     | Conversation         | `agent/` (Claude Code, Codex and DeepSeek engines), `skills/`                                          |
| 6     | Operation surfaces   | `ops/registry.ts`, `ops/context.ts`, `cli/`, `mcp/`, `server/`                                         |
| 7     | Review               | `studio/` (desktop app, NSH), `app/` (browser, React 19 + StyleX)                                      |

```bash
pnpm check:fast   # what CI runs: format, lint (including design lint), types, fast tests
pnpm check        # before pushing: also render tests, scene CI and the headless Studio tests
```

## Community

- Discord: [discord.gg/RVgbsjwgs9](https://discord.gg/RVgbsjwgs9)
- X: [@DoodleBear_Kuma](https://x.com/DoodleBear_Kuma)
- Bilibili: [space.bilibili.com/12236936](https://space.bilibili.com/12236936)
- QQ group: 768722529

## License

[MIT](https://github.com/HumanHarness/MOGA/blob/main/LICENSE). Made by [HumanHarness](https://github.com/humanharness).
