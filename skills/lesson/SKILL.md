---
name: lesson
description: Turn an open bad example into a rule that catches it, like adding a failing test before the fix.
---

1. `search` kind example with verdict bad and open true. Pick the one the person points at, or the oldest.
2. Open the example with `search {ref:"feedback:<id>"}` to see exactly what was judged, and `look` at its frame.
3. Find the rule that should catch it (`lint` output on the example's composition lists rule ids). Check the finding against the original moment. Record whether it catches the issue. Ask for approval before changing project rules.
4. If no rule catches it, describe the missing rule: its id, what it measures, the threshold, and this example as its regression case. Do not weaken an existing rule to make it pass.

Reply with the example, the rule, and whether the check catches it.
