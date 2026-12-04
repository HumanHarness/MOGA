# Studio

Decisions about how the Studio shows a composition and takes a person's picks. Terms are in [GLOSSARY.md](../../GLOSSARY.md).

## 1. No timeline: elements and time are picked on the preview

<a id="no-timeline"></a>
_Accepted 2026-12-04 (#382)._

The Studio has no timeline panel. Its jobs moved onto the preview:

- **Picking elements.** A click picks what is drawn on top at that point; elements that cover nearly the whole frame (a ground, grain, a vignette) come after what else is drawn there, so a click on a title picks the title. A box or a lasso picks what it covers. The selection toolbar's opened part lists the elements drawn **nearest** the pick (附近): on the frame shown, by the edge-to-edge gap between each element's drawn box and the box around the picked ones (overlapping is 0, ties go to the smaller area), eight at most (`core/near.ts`). Grounds, grain and vignettes are listed too (_changed 2026-12-04, replacing "leave out what covers 90 % or more of the frame"_): they come after every other element (by gap alone, being 0 away from everything, they would crowd out the real neighbours). Each is a chip in its kind's colour and icon, a long name wrapped whole. Hovering one outlines it; pressing it adds it to the pick. `elements_at { near, max }` answers the same ranking, so an agent sees what a person is offered.
- **Picking time.** The selection toolbar's range bar sets the stretch a comment or a judgement is about.
- **Seeing what was said.** The play bar under the preview carries a tick over the moment of each comment and good/bad mark of the composition shown, coloured by kind (settled ones quiet); a press takes the playhead there and opens it in a card on the preview with its whole thread (_changed 2026-12-04, replacing "opens its row in 反馈与历史", whose comment list #379 removes_).
- **Feedback on the whole frame.** 批注, at the play bar's right end, needs no pick: it is about the playhead's frame (not the bar's stretch) and every element shown on it, grounds included, none left out (`elements_at` at that time); the note or mark stores them all, and the agent's message names them all (the first ten in full, the rest by id).
- **Moving time.** Besides the play bar and the wheel gestures over the frame, a held sideways drag on the empty space around the frame moves time (across the frame's width is the whole film; vertical travel ignored; a grab / grabbing cursor there); on the frame a press still picks and a drag still boxes or circles.
- **Tabs.** The composition and asset tabs sit in a column down the preview's left side by default (or its right), each with its icon and name, under the tabs a person pinned (a grid that keeps them, as a browser's pinned tabs); the column is as wide as they drag it, and narrow it shows icons only. A person who wants the room for the frame lays them along the preview's header, where a tab not in front folds to its icon unless they ask for every name. Resting on a tab shows a card with a picture of it. The choices are kept on the device.

Why: the timeline was thin (a row per element) and picking one layer among many on it was awkward, while what a person points at is on the frame. With the preview as the one place to pick, the timeline's rows, lanes and zoom go, and so does a second scrub surface beside the play bar. A saved layout that still names the timeline opens without it (`RETIRED` in `studio/panels.tsx`).

Costs: an element that is not drawn at the playhead cannot be picked until the playhead is where it shows (seek there, or pick it from the history or the chat); the order of elements and their stretches are no longer seen at a glance in the Studio (`get_composition`, `look` at a stretch, or `motion` say them).

## 2. Follow mode: the preview follows the agent, and the person wins

<a id="follow-mode"></a>
_Accepted 2026-12-04._

While an agent's reply runs, the preview goes where it changes and looks, as a press of that call's chip would: the composition's tab, the elements it changed picked (several, when one call changed several), the playhead at the start of the change, or at the moment a look asked for, playing from there. It is a toggle in the conversation's header, on by default and kept on the device.

- **Pace.** Each target stays at least 1.5 s. Targets that come faster are not replayed one by one: the preview goes to the latest once the dwell is over. A call is followed once it has landed (its answer is in, or something came after it), so the frame shows the change; a failed call changed nothing and is skipped.
- **What.** Edits and looks only. A lint, a search, a read of the document or a removal is not followed: they would move the preview without showing anything new.
- **The end of the reply.** The preview stops on its last change, paused at its start. It does not loop (the person's decision).
- **The person wins.** A pick, a scrub, a tab switch or a press of play while the agent works pauses following until their next message, a press of the toggle, or the 已暂停跟随 chip beside it. The setting itself stays on.
- **No preview, no following.** Follow never opens the preview: a person who closed it (the 仅对话 layout) wanted the room, and a panel that keeps opening fights that. The toggle's hint says so.
