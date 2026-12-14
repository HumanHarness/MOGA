---
name: fix-notes
description: Fix the open review notes on a composition, one by one, each change naming the note it answers.
---

1. `search` kind note with the composition and filter { status: "open" }.
2. For each note, in time order: look at the frame (`look`), and look for what applies to it: `search` with the note's words for earlier feedback and changes on the same thing (`kind: ["example", "commit"]`) and for the rules it touches (`kind: "rule"`); `lookup` the few that matter. Change the document with the smallest edit (`set_tsx_attr`, `edit_tsx`, `edit_elements`) with `feedback: [<note id>]`, `basis: [<the rules, feedback and commits you followed>]` and a `message` saying what you changed (lint runs when your turn ends). The person keeps or takes back each change, and marks the note resolved once it is fully fixed; a kept note still open is not done yet.
3. If a note asks for something a bad example warns against, say so instead of doing it.

Reply with one line per note: the moment, what you changed.
