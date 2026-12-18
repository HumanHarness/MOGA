---
name: rule
description: Turn subjective feedback into a check the person can review and reuse.
---

Ask which property should change and how they judge it. Show an example at the requested moment with `look`. Describe the proposed bound and its scope. Keep the feedback as a note until the person approves a rule. Use `lint` to check the result and name any checks that could not run.

For TSX, read `lint/rules.json` if present. Preserve other rules. With permission, preview a new rule on one composition using `compositions` and run `lint {composition:"teaser",render:true}`. Only remove the scope after the person approves project-wide use.

```json
{
  "rules": [
    { "id": "title-size", "tag": "Text", "attr": "size", "min": 40, "severity": "error", "compositions": ["teaser"] },
    { "id": "clear", "pair": ["title", "logo"], "at": [1, 2], "max": 0, "compositions": ["teaser"] }
  ]
}
```

Give each rule a unique id. `min` and `max` use the attribute’s units for explicit numbers and numeric keys. Expressions need review. A pair sets a maximum overlap in square pixels of screen-aligned bounds at the listed seconds. It cannot check the painted pixels. Severity defaults to `warn`. For project rules use `overrides: {"credits":{"min":28}}` to change a threshold or severity, or `except: {"credits":"Approved small print"}` for a reasoned exception. Check the other compositions before reporting success.
