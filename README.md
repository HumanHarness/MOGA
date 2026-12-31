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
  <a href="#download"><b>Download 0.3.0</b></a> ·
  <a href="https://app.trymoga.app">Try it in your browser</a> ·
  <a href="#quick-start">Quick start</a> ·
  <a href="#use-it-from-deepseek-harness-claude-code-or-codex">MCP</a> ·
  <a href="https://github.com/HumanHarness/MOGA/blob/main/docs/taste.md">How taste works</a> ·
  <a href="https://github.com/HumanHarness/MOGA/blob/main/docs/guides/README.md">Guides to making films</a> ·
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

MOGA treats a video like code. A video is a text document, rendering is a pure function, and every capability is an operation an agent can call. When you say what's off, MOGA keeps it as a test case, and a limit you agree on becomes a lint rule every later video is checked against. **Code has lint. Now taste does too.**

## Download

**MOGA 0.3.0** is the desktop app's public launch ([what it brings](https://trymoga.app/en/changelog#v0.3.0)).

| Platform             | Download                                                                                                                      |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| macOS, Apple silicon | [MOGA-0.3.0-macos-aarch64.tar.gz](https://download.trymoga.app/v0.3.0/MOGA-0.3.0-macos-aarch64.tar.gz) (signed and notarized) |
| macOS, Intel         | [MOGA-0.3.0-macos-x86_64.tar.gz](https://download.trymoga.app/v0.3.0/MOGA-0.3.0-macos-x86_64.tar.gz) (signed and notarized)   |
| Windows x64          | [MOGA-0.3.0-windows-x86_64.zip](https://download.trymoga.app/v0.3.0/MOGA-0.3.0-windows-x86_64.zip)                            |
| Linux x64            | [MOGA-0.3.0-linux-x86_64.tar.gz](https://download.trymoga.app/v0.3.0/MOGA-0.3.0-linux-x86_64.tar.gz)                          |
| Browser              | [app.trymoga.app](https://app.trymoga.app), nothing to install                                                                |

Every version is on [GitHub Releases](https://github.com/HumanHarness/MOGA/releases) and [trymoga.app](https://trymoga.app/en). The desktop app updates itself. Anyone can download it and start: no invite code or waitlist.

## Features, one by one

Each one as it looks in the Studio.

### Direct an agent in chat

Say what you want ("add a logo, pop the title in"). Claude Code, Codex or DeepSeek adds the layers and motion, and every step shows in the reply.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/workspace-en-dark.webp">
  <img src="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/workspace-en-light.webp" alt="" width="100%">
</picture>

### Circle what is off

Circle a region on the frame or pick a layer. The note knows the layer, the scene and the exact frame, so the agent gets the whole context.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/circle-en-dark.webp">
  <img src="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/circle-en-light.webp" alt="" width="100%">
</picture>

### Good or bad, with one line of why

Thumbs up or down, and a line of why. Each one is a case of your taste.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/feedback-en-dark.webp">
  <img src="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/feedback-en-light.webp" alt="" width="100%">
</picture>

### Compare before and after

See what a change did, side by side, before you keep it.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/compare-en-dark.webp">
  <img src="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/compare-en-light.webp" alt="" width="100%">
</picture>

### Turn a feeling into a rule

"Titles are too small" becomes a bound you agree on (`Text size ≥ 40`), kept with your project in `lint/rules.json`.

### Checked on every video after

The rule lints every composition in the project and points at the one that breaks it.

### The agent reviews its own work

An AI review finds what is off ("the logo sits 52 px below the title") and fixes it before you look.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/review-en-dark.webp">
  <img src="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/review-en-light.webp" alt="" width="100%">
</picture>

## An agent makes the video

Claude Code, Codex or DeepSeek drive MOGA through its CLI or MCP server. They find your footage, write the composition, lint it and render an MP4, all headless, with no timeline to drag.

## You say what's off, once

A note with a verdict ("cards bounce too much, like a toy") is a case of your taste. The agent can look your cases up, and an element you marked bad that comes back unchanged is an error. A limit you agree on goes into `lint/rules.json`, and `moga lint` checks it in every video. [How taste works →](https://github.com/HumanHarness/MOGA/blob/main/docs/taste.md)

## Why it holds up

- **The video is a document.** Compositions are TSX files and reusable assets are JSON. Colours, corners and springs are design tokens (M3 Expressive's), so a video can't drift off its design system.
- **Frame-exact and headless.** Every frame renders the same way on a laptop or in CI, with no display and no GPU.
- **Your rules, not ours.** `moga lint` checks that a film can be drawn as written (syntax, missing media, missing translations) and the rules you set. MOGA has no built-in opinion on how it should look.
- **Taste is measured.** Good and bad marks are regression cases. A bad example that comes back unchanged is an error, not a judgement call. Copying a reference? `compare` reports when each element arrives and lands against it.
- **One registry, three surfaces.** Each operation has a JSON Schema in `ops/registry.ts`. The CLI, the MCP server and the Studio's HTTP API are all generated from it, so an agent can do anything a person can.
- **Multilingual.** One composition, many languages, each checked against its own golden frames.

## How MOGA compares

Feature by feature, next to the tools you know, in four groups by what they are for. From each maker's documentation, release notes and announcements, checked on 2026-12-24.

✓ yes · ◐ partly or with conditions · – not offered, or we found no public mention

### Heavy editing

|                                                  | Premiere 27.0                                                                                                                                                    | DaVinci Resolve 21.2                                                                                                                                                                      | MOGA                                         |
| ------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------- |
| Full multitrack editing, colour and audio mixing | ✓                                                                                                                                                                | ✓                                                                                                                                                                                         | – made for motion graphics                   |
| Works in the browser, nothing to install         | –                                                                                                                                                                | –                                                                                                                                                                                         | ✓ [app.trymoga.app](https://app.trymoga.app) |
| Use it right inside Claude and ChatGPT           | – [planned for 2027](https://news.adobe.com/news/2026/11/adobe-transforms-creative-cloud-tools)                                                                  | ◐ [Studio edition](https://www.cined.com/davinci-resolve-21-1-released-ai-assistant-integration-via-mcp-individual-hdr-trims-and-python-scripting-moves-to-studio/), on the same computer | ✓ one connector                              |
| An agent can change everything in the project    | ◐ its [own assistant](https://www.bottlerocketcontent.com/adobe-creative-agent-ai-assistant-premiere-after-effects-frame-io/) (beta), for media and the timeline | ◐ Studio edition                                                                                                                                                                          | ✓ every operation                            |
| An agent can see the frames it made              | –                                                                                                                                                                | ✓ [since 21.2](https://www.newsshooter.com/2026/11/04/blackmagic-design-davinci-resolve-21-2/), Studio edition                                                                            | ✓ any frame, or a sheet of them              |
| Effects built as a node graph                    | –                                                                                                                                                                | ✓ Fusion                                                                                                                                                                                  | ✓ agents write it too                        |
| Project is text you can diff                     | ◐ [compressed XML](https://community.adobe.com/questions-729/premiere-pro-cc-project-file-prproj-no-longer-xml-1354826), to unpack first                         | –                                                                                                                                                                                         | ✓ TSX files                                  |

### Heavy effects

|                                               | After Effects 27.0                                                                                                                                                             | Caddis 1.1.3                                                                                                                                | MOGA                                         |
| --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------- |
| Works in the browser, nothing to install      | –                                                                                                                                                                              | –                                                                                                                                           | ✓ [app.trymoga.app](https://app.trymoga.app) |
| Use it right inside Claude and ChatGPT        | – [planned for 2027](https://news.adobe.com/news/2026/11/adobe-transforms-creative-cloud-tools)                                                                                | ◐ [MCP](https://docs.caddis.app/editor/agent-access), for agents on the same computer                                                       | ✓ one connector                              |
| An agent can change everything in the project | ◐ through scripts                                                                                                                                                              | ◐ [most of it](https://docs.caddis.app/editor/agent-access), not yet tracking data or single path points                                    | ✓ every operation                            |
| An agent can see the frames it made           | ◐ its [own assistant](https://www.cined.com/adobe-after-effects-ai-assistant-enters-public-beta-whole-project-scope-expression-rigs-and-project-cleanup/), one frame at a time | ✓ any frame                                                                                                                                 | ✓ any frame, or a sheet of them              |
| Effects built as a node graph                 | – stacked layers                                                                                                                                                               | ✓ [a graph in every layer](https://www.cgchannel.com/2026/08/new-motion-graphics-tool-caddis-puts-a-node-graph-in-every-layer/), 180+ nodes | ✓ agents write it too                        |
| Preview drawn live                            | ◐ smooth once cached                                                                                                                                                           | ✓ on the GPU                                                                                                                                | ✓ on the GPU                                 |
| Project is text you can diff                  | ◐ [XML copy](https://helpx.adobe.com/after-effects/desktop/work-with-projects/after-effects-projects/projects.html), binary by default                                         | –                                                                                                                                           | ✓ TSX files                                  |

### Light to medium editing

|                                               | CapCut / JianYing                                                                                                                            | ChatCut                                                                                     | WeftCut 0.9.3                                                                                                        | MOGA                                         |
| --------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- | -------------------------------------------- |
| Works in the browser, nothing to install      | ◐ CapCut only                                                                                                                                | ✓                                                                                           | – open-source desktop app                                                                                            | ✓ [app.trymoga.app](https://app.trymoga.app) |
| Use it right inside Claude and ChatGPT        | ◐ [JianYing's MCP server](https://jianying.com/jianying-pc-mcp.md), [CapCut's plugin for Codex](https://www.capcut.com/tools/capcut-x-codex) | ◐ [MCP](https://chatcut.io/docs/external-agents-and-mcp), for Claude Code, Codex and others | ◐ [MCP](https://github.com/WeftCut/WeftCut/blob/main/docs/mcp.md), for Claude, Codex and others on the same computer | ✓ one connector                              |
| An agent can change everything in the project | ◐ hands the task to its own assistant                                                                                                        | ◐ timeline, captions and motion graphics                                                    | ✓ every editing tool                                                                                                 | ✓ every operation                            |
| An agent can see the frames it made           | –                                                                                                                                            | ◐ its [own agent](https://chatcut.io/blog/best-video-editing-mcp-servers)                   | ✓ [any moment](https://github.com/WeftCut/WeftCut/blob/main/docs/mcp.md)                                             | ✓ any frame, or a sheet of them              |
| Keyframe the look, the motion and the words   | ◐ some properties                                                                                                                            | ◐ [desktop app only](https://chatcut.io/apps/keyframe-animation-video), not the words       | ◐ [not the words](https://github.com/WeftCut/WeftCut/blob/main/docs/data-model.md)                                   | ✓                                            |
| Project is text you can diff                  | ◐ JSON drafts, [encrypted in JianYing](https://voyager.so/blog/capcut-mcp)                                                                   | –                                                                                           | ✓ [JSON](https://github.com/WeftCut/WeftCut/blob/main/docs/data-model.md)                                            | ✓ TSX files                                  |

### Light and automated editing

|                                               | OpusClip                                                                   | Descript                                                                                                                    | MOGA                                         |
| --------------------------------------------- | -------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------- |
| Best at                                       | long videos into shorts                                                    | editing by transcript                                                                                                       | motion graphics                              |
| Works in the browser, nothing to install      | ✓                                                                          | ✓                                                                                                                           | ✓ [app.trymoga.app](https://app.trymoga.app) |
| Use it right inside Claude and ChatGPT        | ✓ [MCP](https://www.opus.pro/mcp)                                          | ✓ [MCP](https://help.descript.com/api-and-mcp/mcp)                                                                          | ✓ one connector                              |
| An agent can change everything in the project | ◐ clips, captions, framing and publishing                                  | ◐ through its own assistant, Underlord                                                                                      | ✓ every operation                            |
| An agent can see the frames it made           | – [says it cannot](https://www.opus.pro/blog/opusclip-mcp-tools-reference) | –                                                                                                                           | ✓ any frame, or a sheet of them              |
| Keyframe the look, the motion and the words   | –                                                                          | ◐ [position, size, rotation, crop, opacity](https://help.descript.com/effects-animations-transitions/animate-visual-layers) | ✓                                            |
| Project is text you can diff                  | ◐ a clip's edit, as JSON                                                   | –                                                                                                                           | ✓ TSX files                                  |

If a cell is wrong or out of date, [open an issue](https://github.com/HumanHarness/MOGA/issues/new).

## The Studio

The Studio is where a person watches and judges. Play the video, click or circle what you mean on the frame (the elements drawn nearby are one press away) and set the stretch it is about, then say good or bad with one line of why. Talk to the agent about what you're looking at: `@` a composition, element or asset, `/mark`, `/fix-notes`. The desktop app is native ([NSH](https://nsh.dev)); only the preview is a web view, and it is the render stage itself, so what you see is what renders.

### The workspace

Chat with the agent on the left and the preview in the middle, with a column beside it for the open tabs and the composition's elements. There is no timeline panel: you pick elements and moments on the preview itself. History opens from the preview's header when you need it. What the agent changed in a reply waits for your OK.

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

### The composition's elements, top to bottom

Under the tabs beside the preview, the composition's own elements are listed in the order they come on, each with its kind's icon and colour. Rest on a row and the preview outlines it; press it to pick it, as a click on the frame does; a nested composition opens in its own tab.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/elements-en-dark.webp">
  <img src="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/elements-en-light.webp" alt="The composition's elements" width="100%">
</picture>

### Pick an element on the frame

Click the preview to pick an element: its path, its stretch, the elements drawn near it and its actions.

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

A bad mark becomes a regression case lint runs every time; a good one becomes a reusable example.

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

### Comments on the play bar

Each comment and good or bad mark is a tick on the play bar, coloured by kind; a press jumps there and opens its card.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/comments-timeline-en-dark.webp">
  <img src="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/comments-timeline-en-light.webp" alt="Comments on the play bar" width="100%">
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

### Compare a whole step

From the history, a whole step of agent changes before and after: both versions whole, each at its own length.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/compare-step-en-dark.webp">
  <img src="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/compare-step-en-light.webp" alt="Compare a whole step" width="100%">
</picture>

### Marketplace

The same Marketplace as [trymoga.app/market](https://trymoga.app/en/market): projects, bundles, components, skills, colour looks, design tokens, rules, pictures, video, music and sound effects. Preview first, import with one press; a project opens in its own window, and your own project or items publish from here too.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/market-en-dark.webp">
  <img src="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/market-en-light.webp" alt="Marketplace" width="100%">
</picture>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/market-projects-en-dark.webp">
  <img src="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/market-projects-en-light.webp" alt="Projects in the Marketplace" width="100%">
</picture>

### Library

Compositions, assets, references and skills, with their good and bad marks, across every project.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/library-en-dark.webp">
  <img src="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/library-en-light.webp" alt="Library" width="100%">
</picture>

### Media

Video, pictures, audio, subtitles and code brought into the project.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/library-media-en-dark.webp">
  <img src="https://raw.githubusercontent.com/HumanHarness/MOGA/main/docs/readme/studio/library-media-en-light.webp" alt="Media" width="100%">
</picture>

#### Compare camera Log footage with its original colours

When the Studio recognises camera metadata on first import, a notice names the video and the preset it applied.
If several videos get presets, you see one summary. Check each file’s preset in the library.

1. Open the video or picture in the library. For a video, pause on a frame you want to compare.
2. When a preset is active, press and hold **Hold for original** above the preview to see the file’s original colours.
3. Release to see the preset again. Only this preview changes. Compositions, renders and exports keep the preset.

To change just one shot, select its video or picture layer in the composition. Open its properties or its
**Log interpretation** node. **Log preset** starts at **Inherit from media**. Choose another preset or switch
off **Enable Log** for that layer. To reveal the correction gradually, key **Log strength (%)** from 0 to 100.
The preset and switch change on the keyframe. These edits appear in the export.

To clear the preset for layers that inherit it, choose **Use original colours** in the import notice
or the palette menu. Choose **Restore preset** in the next notice to undo this. Later, you can select the preset
again under **Log interpretation** above the preview or by right-clicking the file in the library.

For pictures and videos without a detected preset, match **both** the curve and the gamut to the camera settings.
For example, Sony S-Log3 can use S-Gamut3 or S-Gamut3.Cine. If the footage already has a Log conversion baked in,
leave it on **Use original colours**. Importing the same file again preserves your choice.

Automatic detection covers supported ARRI and Fujifilm MXF metadata and Sony S-Log3 metadata in MP4, MOV or M4V.
When importing by path, keep Sony’s XML beside the video (for example, `C0765M01.XML` beside `C0765.MP4`).

A video with no such metadata whose blacks are lifted and colours flat gets a notice that it looks like Log footage.
Choose **Choose curve** to open the curves, the camera maker’s first when the file names it. Nothing is applied until
you pick one. `moga colour_hint media/clip.mp4` gives the same answer and the measurements behind it.

From the project directory, use the first command to apply Sony S-Log3 / S-Gamut3.Cine and the second to clear it.
Replace `media/clip.mp4` with your file’s path and choose a [preset ID](core/colour-interpretations.json).

```sh
moga interpret_media media/clip.mp4 slog3-sgamut3cine
moga interpret_media --input '{"media":"media/clip.mp4","colour":null}'
```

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
pnpm studio:web && pnpm serve     # the Studio in a browser, at the address it prints (needs NSH: scripts/dev-tools.sh, docs/dev-setup.md)
pnpm studio                       # the native desktop Studio (run pnpm serve first)
```

In any MOGA project folder:

```bash
moga help                          # every operation
moga lint teaser                   # what the compiler refuses, missing files, and your own rules
moga add-note --composition teaser --t 6.4 --element cta --verdict bad --text "the button presses too fast"
moga cases                         # list what was marked good and bad
moga still teaser 4.4 # render one frame
moga render teaser                 # MP4
moga ci                            # lint, golden frames and contact sheets for every composition
```

### Use it from DeepSeek Harness, Claude Code or Codex

In DeepSeek Harness, open **Plugins → Add plugin** and enter `moga-studio` (or run `npx @deepseek-ai/dsh plugin --profile web add moga-studio`), then say what film you want in a new session.

In Claude Code, add it once from npm, no clone needed:

```bash
claude mcp add moga -s user -- npx -y moga-studio@latest mcp
```

For Codex, or any other MCP client, the command is `npx -y moga-studio@latest mcp` (`@latest` has npx fetch the newest MOGA when it starts, not the copy it cached the first time). MOGA's engine, `moga-gpu`, comes with the package for macOS, Windows x64 and Linux x64 (from a checkout, `cargo build --release --manifest-path engine/Cargo.toml` builds it). Rendering also needs ffmpeg on your `PATH`; `npx -y moga-studio doctor` checks both and prints the command for what is missing. The [package page](https://www.npmjs.com/package/moga-studio) has the details.

The server lists the tools an agent uses on almost every step (`search`, `lookup`, `look`, `lint`, `describe`, `inbox`, `trail`, `get_composition`, `timeline`, `element_params`, `put_composition`); the agent changes a composition as its TSX file, with its own file tools, plus `load_tools`, which names the rest by area, and `run`, which calls any of them. An agent's context then holds a few thousand tokens of tools instead of tens of thousands. To list every operation as its own tool, set `MOGA_MCP_TOOLS=all`.

Working in this repo, its `.mcp.json` already registers `moga mcp`, so Claude Code picks it up when you open it. To use your checkout in any folder: `claude mcp add moga -s user -- node <path-to-repo>/cli/moga.ts mcp`.

One server works across projects: `use_project`, `open_project` and `new_project` switch between them, and `import_file` brings files in from your computer. Rendered frames come back as images, so the agent sees what it made.

Or run it in Docker, with the engine and ffmpeg included (the first build compiles the engine):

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
components/<tag>/         elements of your own, placed in compositions by name
compositions/<name>.tsx   a composition in TSX: elements, their times and keyframes (a project in JSON is converted when MOGA opens it)
library/                  marked examples: good ones to reuse, bad ones as regression cases
golden/                   reference frames for CI
```

## Contributing

MOGA is built with [axiomatic design](https://github.com/HumanHarness/MOGA/blob/main/docs/design.md): every feature starts as a functional requirement in `design/axioms.json`, and `pnpm lint` keeps the dependency matrix triangular. Each level may depend only on lower ones. Read [AGENTS.md](https://github.com/HumanHarness/MOGA/blob/main/AGENTS.md) before changing code; agents and people follow the same rules.

| Level | Design parameter     | Paths                                                                                                |
| ----- | -------------------- | ---------------------------------------------------------------------------------------------------- |
| 1     | Scene document model | `core/core.ts`, `ops/project.ts`, `ops/library.ts` (cases and templates), `tokens/`, `packages/m3e/` |
| 2     | Deterministic stage  | `engine/`, `runtime/engine-stage.ts`, `ops/stage-server.ts`                                          |
| 3     | Rule sets            | `core/lint.ts` (data)                                                                                |
| 4     | Headless render      | `ops/render.ts`                                                                                      |
| 5     | Verification         | `ops/verify.ts` (lint summary, golden frames, reports)                                               |
| 5     | Conversation         | `agent/` (Claude Code, Codex and DeepSeek engines), `skills/`                                        |
| 6     | Operation surfaces   | `ops/registry.ts`, `ops/context.ts`, `cli/`, `mcp/`, `server/`                                       |
| 7     | Review               | `studio/` (desktop app and, through `pnpm studio:web`, the browser, NSH)                             |

```bash
pnpm check:fast   # what CI runs: format, lint (including design lint), types, fast tests
pnpm check        # before pushing: also affected render tests, scene CI, UI budgets, an 80-step fuzz and the heavy poster
pnpm ui:check     # rerun the local UI budget, 400-step seeded fuzz and heavy poster (requires NSH and FFmpeg)
```

## Community

- Discord: [discord.gg/RVgbsjwgs9](https://discord.gg/RVgbsjwgs9)
- X: [@DoodleBear_Kuma](https://x.com/DoodleBear_Kuma)
- Bilibili: [space.bilibili.com/12236936](https://space.bilibili.com/12236936)
- QQ group: 768722529

## License

[MIT](https://github.com/HumanHarness/MOGA/blob/main/LICENSE). Made by [HumanHarness](https://github.com/humanharness).
