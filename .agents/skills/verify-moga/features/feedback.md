# Feedback: notes, trail, fixes and verdicts

## Sub-features

- `add-note`: a comment at a moment or over a stretch (`t`, `to`), optionally on an element.
- `trail`: every note as a thread, what each fix changed, the verdicts, and the values accepted fixes set.
- `resolve-note` (agent says what it changed), `review-note` (the person's verdict), `reply-note`, `set-note-status`.
- Good / bad marks (`mark-example`, `rate-example`, dimensions and phrases) and `answer-finding` for a judge's findings.
- `inbox` and `mark-read`: what is new to the caller (a person or an agent) since they last looked, who wrote each message (side, account, device, program) and whose move it is; an agent's edit over MCP answers `inbox: n` while feedback waits for it ([decision](../../../../docs/decisions/sync.md#inbox)). `list_notes` takes no composition (every one), `q`, `unread` and `awaiting`; `search kind note` passes them on.

## How to get to it (user POV)

In the Studio, pick something on the preview (the toolbar and a comment's card are moved by a drag on their empty surface, which rises while hovered or pressed; a click, a box or a lasso; each press adds to the pick or takes an element out, the same on the frame, the element list and the toolbar's chips, and a press on nothing clears it; the selection toolbar, whole from the pick on with no hover, sets the stretch and shows the picked elements as one row of chips, 已选, over the elements drawn nearest the pick, 附近: a chip pressed moves to the other row); the feedback card takes the comment or the good/bad judgement. Each comment and mark shows as a tick on the play bar; pressing one goes there and opens it with its thread in a card on the preview. 批注 beside the play bar comments on what the tab shows, whole, at the playhead (the film, or the nested composition or element of a layer's tab), picking nothing (`studio/test/playbar-ticks.test.tsx`, `nearby.test.tsx`, `selection-model.test.tsx`, `toolbar-drag.test.tsx`, `toolbar-press.test.tsx`, `comment-frame.test.tsx`, `comment-previewed.test.tsx`, `feedback-settle.test.tsx`). An agent reads `trail` before it changes a composition and answers with `resolve-note`.

To give an external MCP agent a component to reuse, select the target element, type `@` in its feedback, and choose the component. Save the feedback, open **To agent** and choose **Outside agent**. In the stdio `inbox` result, check the target element, frame, JSON Pointer and `mentions` (for example, `component:dot-field`). Read its prop schema with `lookup`. Choosing **Built-in agent** puts a quote in the conversation draft. A quoted or @-mentioned composition note includes the target and the IDs mentioned in its text.

## Recalling a version on another copy

On a TSX composition, use `add_note` and keep the returned id. Edit a value. As a person, run
`judge_feedback --composition main --id <id> --text "More space" --selection keep`. Edit it again and reopen the
discussion. On a fresh live copy without the original history, call `recall_feedback {id}` over MCP. Check
`before.files`, `judged.files` and `current.files` for the three values. A saved judgement remains available by its
reply id. A held discussion is hidden from the agent and the agent cannot call `judge_feedback`.

## Driving it with verify-moga

```bash
curl -s -X POST http://127.0.0.1:$PORT/api/ops/add_note -H 'content-type: application/json' \
  -d '{"composition":"teaser","t":1,"text":"verify: the title holds too long"}' | tee $RUN/evidence/add_note.json
node cli/moga.ts trail teaser --project $RUN/project | tee $RUN/evidence/trail.txt
grep -rl <note id> $RUN/project      # → library/examples/<id>.json
```

Return in the toolbar's words and the chat's composer: on a touch screen with only the on-screen keyboard (an iPad's has no Shift+Return), Return starts a line whatever the send setting and the send button sends; once a key only a keyboard of keys has is heard (a shortcut, Ctrl/⌘ or Alt with Enter, an arrow in the composer), the setting holds again, so a Magic Keyboard keeps Enter to send; a desktop is unchanged (`studio/ui/send-keys.ts` `sendKeyFor`, `studio/ui/keyboard.ts`): `test/send-keys.test.ts` (the decision), `studio/test/return-key.test.tsx` (headless iPad and macOS: Return adds a line in both, the buttons send, Ctrl/⌘+Enter heard brings Enter back, a desktop's Enter sends).

Which element a row or chip names, before it is pressed: the tab column's element rows and the toolbar's chips (已选 and 附近) end their names with the element's main colours as dots (up to three; the stage reads them from its props in the theme shown after each load and theme, `colors` in `runtime/host.ts`, `core/element-colors.ts`; a picture, a video, code and a nested composition have none), and a row, a chip or a nested composition's tab hovered, or held by a finger, outlines the element in the light hovered look without picking it (`studio/features/peek.ts`): `test/element-colors.test.ts` (the colours from props), `studio/test/element-peek.test.tsx` (web, desktop and iPad sizes, light and dark: dots, hover, release picks, drag off picks nothing, toolbar chips, a tab), `studio/test/peek.test.tsx` (headless iPad: a finger held, let go, dragged off), `studio/test/sweep.test.tsx` (headless iPad: on the element list a finger held then slid sweeps the outline over three rows and picks nothing, held at the bottom edge scrolls the list, a tap picks, a flick scrolls with no preview; `studio/features/row-sweep.ts`).

In the web Studio, drag from empty space across one corner of an element. Check that the theme-coloured marquee highlights the element as soon as it touches. Release and drag the element by its middle, its right handle and the ring above it. Check the position, width and rotation after each release and undo each change. Quote a region and check that only the reference screenshot uses a red edge. See `test/studio-preview-transform.test.ts`, `test/web-engine-stage.test.ts`, `test/preview-canvas-monkey.test.ts` and `pnpm verify:preview-canvas`.

For edits that change the picture, follow [held-stage.ts](../../../../studio/features/held-stage.ts). Drag a text layer and a rectangle separately. Pause mid-drag and check the pixels and handles together. Check that no mutating operation ran. Cancel with Escape and check that both return to their saved positions. Repeat and release, then check that one undo restores the previous frame. Run `test/value-tune.test.ts` for delivery before paint and coalescing within a frame, and `test/held-writes-lint.test.ts` and `test/held-value.test.ts` for the import boundary and the handoff to the saved document.

A picked element's box frames what the stage draws (its clip, a component's drawing, a change of shape while the frame holds), and its name tab is one line, icon and name, kept on the frame: `test/follow-box.test.ts` (Chromium) checks the boxes the stage sends; `studio/test/pick-box-shots.test.tsx` (web) takes the pictures.

Proof: the note written over HTTP comes back through the CLI `trail` and MCP `list_notes`, and its file is in the project. Studio: `studio/test/feedback-card.test.tsx` drives the card (against `node scripts/studio-seed.ts`). History is a list of versions (no comment cards; a version made for a comment shows its words): `studio/test/history.test.tsx` (web) opens it on the newest version before and after, opens the version made for the logo comment, goes back to before one and names one; `studio/test/compare-step.test.tsx` checks the compare bar over the play bar and the changed stretches lit on it. The conversation with the preview closed (conversation + History, no preview): `studio/test/chat-only.test.tsx` (web) picks a version and sees its before/after frames inside History; `studio/test/chat-only-drop.test.tsx` (headless desktop) drops a file on the conversation (then follows the toast to the library, where it is listed first as 新) and on the start screen's AI card. With no preview on screen a reply that changed the film carries its own frames in the conversation (one pair for the whole turn, playing only the stretches it changed, its parts as chips, the five looks and 全片; an orchestrator's reply carries what its assignments changed): `studio/test/turn-frames.test.tsx` (web, against `studio-seed.ts` plus `scripts/studio-seed-turns.ts`). `studio/test/chat-only-review.test.tsx` (web) checks the loop and the composer's +; `studio/test/composer-draft.test.tsx` (web) the draft kept across a panel switch and ↑ ↓ recall. `studio/test/compare-settings.test.tsx` (web): the compare bar over History's own frames (outlined changes on by default and toggled, a wipe from its chip, a drag on the frames keeping side by side). The start screen and the invite-code screen only offer the language; how the window looks (light or dark, the colour) and the layout (对话 + 预览 or 仅预览, each a real screenshot) are asked in two steps when the first project opens: `studio/test/launcher.test.tsx`, `studio/test/beta.test.tsx`.

Inbox: a person writes over HTTP while an agent works over MCP (client name `claude-code`); the agent's next `put_composition` answers `inbox: 1`, its `inbox` shows the new message with `who` and `awaiting`, and the person's `inbox { peek: true }` shows the agent's reply. `test/inbox.test.ts` drives it, and the reads land in `library/reads.json`. Studio: a tick with news is larger and in the primary colour; opening it reads it; its right-click menu marks it read or unread; each reply in the card names its writer and device (`claude-code · MacBook-Pro`, `我 · iPad`).

## Close reasons and feedback tags

Use two disposable projects and separate homes. Build the TSX preview with `node scripts/engine-wasm.ts`.
Launch the Studio demo from `node scripts/studio-seed.ts` and put two tags on a library item in A over HTTP.

```bash
curl -sf -X POST "http://127.0.0.1:$PORT/api/ops/add_note" -H 'content-type: application/json' \
  -d '{"on":"asset:title","text":"封面","tags":["像在呼吸","稍慢"]}'
node cli/moga.ts list_feedback_tags --project "$RUN/project" --json
```

Run `studio/test/feedback-tags.test.tsx` on A in both themes. Set the test's `moga.server` to the isolated
server address if the test host does not pass through `MOGA_SERVER`. Open the title feedback from the panel,
add 👍 and type 呼吸. Only 像在呼吸 should match. Pick it and open the star control. Star the phrase and remove
both defaults. In B with the same Studio preferences, only the starred phrase should appear. Unstar it and
return to A. The original tags stay on the feedback through closing as not planned and reopening. Remove them
individually. Old project shortcuts and hidden defaults stay local (`test/feedback-favorites.test.ts`).

Read `list_feedback_tags` via CLI and MCP. Include closed feedback, omit held and chat-only feedback from
outside agents, and check that an agent can suggest a phrase in its message without applying tags, changing
Taste or speaking for a person (`test/mcp.test.ts`, `test/feedback-state.test.ts`).

Use `tag_note { composition, id, tag }` over HTTP. Read the same words with `list_notes { tag }` or
`search { kind: "note", tag }` and check `trail`. A tag changes no verdict or selection. Test
`set_note_status { status: "resolved", reason: "not_planned" }` on a fix awaiting approval, then reopen
with `status: "open"`. The earlier reason stays on the thread and no fix was accepted. See
`test/feedback-state.test.ts` for older projects and library items.

## Shared work through the built-in tools and MCP

Run `node --test test/collaboration-agent.test.ts` for desktop chat tools and a separate stdio client on a temporary project. Reproduce one participant schedule with `SCHEDULE_SEED=2`. The test uses an in-memory room and the actual tool processes. No model or Hub account is needed.

1. Have another member edit a TSX element and leave a note. In an unrestricted chat or external MCP client, find `presence` in `load_tools` and run it. The response excludes the caller, chat titles, device names and private paths. The Studio and CLI keep their own participant list.
2. Ask `history` for that composition, then for its element. Use the returned commit to inspect the field before and after, and include `path` to read the saved file. Check that `search` with kind `note` finds the other member's note and `trail` names its author. Reading leaves the current version unchanged.
3. Close Studio and read presence over stdio again. Expect `scope: local-agents`. The room's remote list is unavailable in this scope. The agent still cannot call `presence_set` or `get_chat`.

## Gotchas

- Notes are anchored to a version (`anchor.version`); after an edit the trail says whether kept values still hold.
- Notes today carry `scene`; with the document-model change they carry `elements` (element ids). Update this file when it lands.

In two copies post the first two replies at once. Both ids must occur once in the thread, including after a new copy joins. Add different tags and remove a tag while a peer adds another. Check that the independent additions remain and that the removed tag stays gone. See `test/collaboration-races.test.ts` and `test/sync-collections.test.ts`.
