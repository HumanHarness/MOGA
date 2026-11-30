# 0007 A native Studio, judged examples and agent conversations

Date: 2026-11-30 · Status: accepted

## Context

- People review a video by pointing: "this frame is wrong", "this card bounce is right". Notes on a composition
  (`add_note`) were lost once a fix resolved them, so the same mistake could come back and nothing would notice.
- Good work had no way to be reused except copying JSON by hand.
- The agent ran only from a terminal. A person who wanted to say "here, this button" had to describe the time and
  the place in words.
- The browser Studio (`app/`, React) needs a browser and a dev server. Vain asked for a native app with good
  performance and low memory, in Material 3.

## Decision

**Judged examples are regression cases.** `mark_example` saves a verdict (good or bad), a scope (composition,
range, frame, scene, track, layer, asset), an optional circled region, a note, a still and a fingerprint of the
element as it was. `check` fails with `example/repeat` when a bad element comes back unchanged. `guard_example`
renders the bad element on its own and proves which rule catches it; an open bad example with no guard is a missing
rule. Good examples are promoted to assets or to templates at three sizes (clip, track, composition) and inserted
with `use_template`. They live in `<project>/library/`, beside the documents, so they travel with the project.

**Conversations are operations.** `chat_send` runs one agent turn on Claude Code (Agent SDK with the user's own
login), Codex (`codex app-server` JSON-RPC) or DeepSeek (OpenCode Go, an OpenAI-compatible loop with our own MCP
client). Every engine gets the same MCP server (`moga mcp`), so an agent can do nothing a person could not do from
the CLI. A message carries quotes (messages, moments with a region, examples), @-mentions and a `/skill` as data;
the conversation is a JSON file in `<project>/chats/`.

**The desktop Studio is an NSH app.** We compared NSH and OpenCode's native shell for a video tool:

|                | NSH 0.7                                                      | OpenCode shell   |
| -------------- | ------------------------------------------------------------ | ---------------- |
| UI             | native views (AppKit, Win32, GTK), Tailwind classes, signals | its own renderer |
| Web content    | `WebView` with a message bridge on every platform            | none             |
| Memory at idle | about 20 MB                                                  | about 70 MB      |
| Tests          | headless and per platform, with screenshots                  | none for apps    |

The preview must be MOGA's stage page (HTML), so a web view is required, and NSH is the only one that has one.
Everything else (conversation, library, timeline, circling) is native. The stage page gets a small host channel
(`runtime/host.ts`) that the web view drives with string messages. The React Studio stays as the browser version
and the headless UI test.

## Consequences

- A fix can no longer silently bring back a mistake a person already marked.
- The theme is generated from m3e-kit (`scripts/studio-theme.ts`), so the app, the browser Studio and the videos
  share one palette.
- `nsh` is a developer tool, not an npm dependency: CI does not build the desktop app; `pnpm studio:shots` takes its
  pictures locally.
