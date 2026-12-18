---
name: reuse
description: Build what the person asks from good examples - templates and promoted assets - before making anything new.
---

1. `search` kind template, `search` kind asset and `search` kind example with verdict good. Pick what matches the ask by its note and tags.
2. Reuse a TSX composition with `import Intro from './intro.tsx'` and `<Intro id="intro" start={0} />`. For a JSON template, read `library/templates/<name>.json` and write the matching elements in the composition’s TSX file. Use `search {ref:"asset:<name>"}` for an asset’s values. Preserve the timing and colours unless the person asks to change them.
3. When the person marks something good and it is not reused yet, suggest a clear name and ask whether to reuse it.

Reply with what you reused, from which example, and where it now sits on the timeline.
