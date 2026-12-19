# Extensions with a panel

An extension is a folder with an `extension.json` and the TSX of its panels. `wind` steers particles with one hand and writes
two keyframe tracks. `place` moves a layer to one of nine places and writes two numbers.

## What a panel is

`definePanel` takes a component. It runs each time something it reads changed, and answers controls: `Pad`, `Slider`,
`Button`, `Text`, `Row` and `Column`. MOGA draws them with the Studio's own. Types come from `@moga/panel`
([core/panel-sdk.ts](../../core/panel-sdk.ts)).

| Reads                                                   | Answers                                                                               |
| ------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| `useTarget({ name: { label, min, max, attrs, turn } })` | The numbers it steers. The person chooses which attribute each one is, and its range. |
| `useSelection()`                                        | What is selected, or null.                                                            |
| `usePlayhead()`                                         | The time, in the composition and in the element.                                      |
| `useTheme()`                                            | `light` or `dark`.                                                                    |
| `useState(first)`                                       | State that stays while the panel is open, also when its code is saved again.          |

In a control's handler, `preview` shows values on the stage and writes nothing. `commit` writes the whole gesture as
keyframes in one edit, and one undo takes it back. `cancel` drops it. `set` writes plain numbers in one edit.

## What it cannot do

Each open panel runs in its own process with no access to files, the network or other programs, and with 8 MiB of memory and
4 ms for each event. It reaches only numbers on the attributes the person chose. An expression or a linked value is left
alone. A file someone else changed during the gesture is left as they made it.

## Trying one

```sh
moga install-extension ./examples/extensions/wind
moga enable-extension @local/wind --input '{"operations":["read_tsx","performance_keys","set_tsx_attrs"]}'
```

Open the project in the Studio, select an `<Emitter>` and press Wind in the rail. Save `panel.tsx` while it is open: the new
version takes over after the gesture in hand. If it does not load, the last good one goes on.
