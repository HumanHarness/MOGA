# Extensions

Extensions are an experiment: turn them on in Settings → General. What an author writes today may need a change later.

An extension is a folder with an `extension.json` and the TSX of its panels and views. A **panel** describes controls and
MOGA draws them. A **view** draws itself, with anything NSH has (macOS so far). `wind` steers particles with one hand and writes
two keyframe tracks. `place` moves a layer to one of nine places and writes two numbers. `handheld` is a view that makes a
camera or a layer sway as if a person held it, as ordinary keyframes. `aurora` is a view that adds a render node. `ease` is a view
that draws a speed curve and puts it on keyframes that are there. `comfyui` is a view that runs a workflow of a
[ComfyUI](https://github.com/comfyanonymous/ComfyUI) on this computer again with other words and puts the picture or video in
the composition.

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

## What a view is

`contributes.views` names a `.tsx` file whose default export is an [NSH](https://github.com/HumanHarness/nsh) component. It
imports `nsh` (views, text, `Canvas`, `Shader`, signals, `Storage`), `nsh/base` (the ready-made controls) and
`@moga/extension` ([core/view-sdk.ts](../../core/view-sdk.ts)):

```tsx
import { Text, View } from 'nsh';
import { call, moga } from '@moga/extension';

export default function Tilt() {
  const set = () => call('set_tsx_attrs', { path: moga().path, sets: [{ element: moga().element, attr: 'rotate', value: '{8}' }] });
  return (
    <View class="bg-primary rounded-lg p-3" onPress={set}>
      <Text class="text-primary-foreground">Tilt {moga().element ?? 'nothing'}</Text>
    </View>
  );
}
```

- `moga()` is where the person is: the composition, the selected element, the playhead and the theme. A component that
  reads it follows it.
- `call(operation, input)` runs an operation that `grants.operations` names. Unlike a panel, a view may write any attribute
  of any element in the project's compositions. Each call is one edit with its own undo.
- With `edit_tsx` and `write_tsx_nodes` a view also adds, moves and deletes elements and nodes. A panel may not ask for them.
- With `bring_media` it brings a picture, video or sound from one of its hosts into the project: `call('bring_media', { url, name })`
  answers the `src` an element takes. MOGA downloads it, so a long video does not pass through the view's memory.
- `grants.network` lists the hosts it may reach: `["api.example.com", "*.example.com", "localhost"]`. The person sees them as
  they accept the extension. Without the list it reaches none. `fetch(url, { method, headers, body })` of `@moga/extension`
  asks one, and answers `status`, `text()`, `json()` and, for a picture, `dataUrl()`. MOGA sends the request, so NSH's own
  `fetch` reaches nothing. A redirect is answered, not followed. MOGA's own server refuses an extension, also on
  `localhost`.
- The Studio's colours are there as classes (`bg-primary`, `text-foreground`).

It runs inside the Studio in a QuickJS of its own, with 128 MB of memory and 100 ms for each event, and no access to files or
programs. Code that loops is cut and goes on at the next event; code that fills its memory is stopped, and the Studio offers
to open it again.

To add a **render node**, add a `<Shader>` whose GLSL is in its `frag`, as `aurora/node.ts` does. Each `uniform` is an attribute
the person can keyframe. The engine draws it on the stage and in every export, and the composition needs nothing of the
extension afterwards. Take time from `uT`, so a frame always draws alike.

The controls of `nsh/base` come without a look: give a `Slider` its `trackClass`, `indicatorClass`, `rangeClass` and
`thumbClass`.

Best practice: keep what must last in `Storage` (signals start over when the code is saved), split long work over several
events, draw on a change and not on a timer, and stop timers with `cleanup`.

## Accepting one

The person accepts the operations and hosts once, for every project, and can turn the extension off in one project
(`disable_extension`) or take everything back (`everywhere`). An update that asks for more waits, and the version they
accepted goes on.

## Trying one

```sh
moga install-extension ./examples/extensions/wind
moga enable-extension @local/wind --input '{"operations":["read_tsx","performance_keys","set_tsx_attrs"]}'
```

Open the project in the Studio, select an `<Emitter>` and press Wind in the rail. Save `panel.tsx` while it is open: the new
version takes over after the gesture in hand, or once a view has drawn itself. If it does not load, the last good one goes on.
