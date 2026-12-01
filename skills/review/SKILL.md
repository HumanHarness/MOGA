---
name: review
description: Review a composition before a person does - rules, bad examples, the judge - and list what to change by moment.
---

Review the composition the person is looking at (or the one they mention).

1. Run `lint` (render rules on) and `check_examples` for it.
2. Run `judge` once if OPENCODE_GO_API_KEY is set; otherwise look at a contact sheet (`sheet`).
3. Answer with a short list ordered by time: the moment (seconds and frame), the scene and layer, what is wrong, and the fix. Put anything that repeats a bad example first and name the example.

Change nothing. Ask before fixing.
