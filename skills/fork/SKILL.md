---
name: fork
description: Fork a reference video like a repository - keep its timing and motion, swap in this product's own UI from its codebase and the project's assets.
---

The person dropped in a reference video (an @-mentioned reference, or the one marked good) and wants the same film made with their product. Keep what moves and when; replace what is shown.

1. Read the reference. `search` kind reference for its marks (good stretches and regions are what to copy; bad ones are what to leave out). Look along it with `look` on the reference (from/to: a grid every 0.5 s, then closer around each cut and each arrival) and write down its shots: from when to when, what enters, how (rise, scale, blur, typing, a press), where it lands, and the camera.
2. Read the product. `search` kind codebase names its folders and token files; read the theme or token files and the components the shots need with your own file tools (a chat list, a composer, a button). @-mentioned code files are what the person wants shown: start from those. Put the product's colours, corners and type into the project's tokens; rebuild each screen from the component's real structure, copy and spacing, never a look-alike.
3. Map each reference element to one of ours, in a short table in your reply: reference element, our element (asset, component or code file), shot.
4. Build one composition with the reference's shot times, and give every move a motion preset (`search` kind preset) whose arrival and landing match what you wrote down. Lay out first; lint must pass.
5. Measure, do not eyeball: `compare` each shot against the same stretch of the reference (crop with region to one element). Fix what it names (late, early, arrives sharp where the reference blurs) and compare again until the lag is within two frames.
6. `look` at the key frames, light and dark, and reply with the table, the composition name, and the compare numbers before and after.

Never copy the reference's own content: its names, logos and sample text go into `forbiddenNames`.
