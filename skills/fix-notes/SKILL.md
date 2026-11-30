---
name: fix-notes
description: Fix the open review notes on a composition, one by one, and resolve each with what changed.
---

1. `list_notes` with status open for the composition.
2. For each note, in time order: look at the frame (`still`), change the document with the smallest edit (`set_props`, `set_motion`, `patch_composition`), run `lint`, look again, then `resolve_note` with what you changed.
3. If a note asks for something a bad example warns against, say so instead of doing it.

Reply with one line per note: the moment, what you changed.
