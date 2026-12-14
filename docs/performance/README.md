# Turn a recording into keyframes

## Record a position in Studio

Pause on a local TSX layer with editable numeric `x` and `y`. Select the layer and press the recording button beside Play. Press in the preview where the layer should start. The pointer sets its absolute position, so pressing away from the layer can make it jump.

Drag to move. The clock starts on the first press, keeps running while you lift and stops at the layer end or when you press Stop. Press again during a pause to continue the same take. Review the path and time range. Redo starts over at the original playhead and Cancel discards the take. Neither changes the file.

Apply writes both axes with one `apply_take`. Undo once to restore both. To redo only the middle, move the playhead to the start of that stretch and stop at its end. For other attributes, layers or channels use the operation below.

## Capture an input for reuse

Open [capture.html](capture.html) locally. Use a mouse, trackpad or pen to draw, pause and lift. Save the recording beside your project as `take.json`. The first press sets zero. The pad records one pointer at a time and saves only the events the browser delivers. Some devices report a constant pressure while pressed.

Use one take for several values. For example, let horizontal motion steer an element and the press brighten a second one. Choose `x`, `y` (positive down), `pressure` or `pressed` with `channel`. Each goes from zero to one. Set `low` and `high` separately on each call to change the output range or reverse it. The recording remains intact.

## Try a short recording

With a local MOGA server running on a copy of your project, run this from the folder containing the recording. Set `PORT` to the server's port.

```sh
jq '.low=100 | .high=900' take.json |
  curl -fsS "http://127.0.0.1:$PORT/api/ops/performance_keys" -H 'content-type: application/json' --data-binary @- > keys.json
jq -e 'select(.ok) | .result.value' keys.json
```

`performance_keys` only returns a value. To replace an entire numeric animation, pass that value to `set_tsx_attr`. Check the element and attribute first with `read_tsx`. For example, use this with a project containing the [layers fixture](../../engine/fixture/source/layers.tsx) in `compositions/layers.tsx`.

```sh
jq -e 'select(.ok) | {path:"compositions/layers.tsx",element:"badge",attr:"x",value:.result.value}' keys.json |
  curl -fsS "http://127.0.0.1:$PORT/api/ops/set_tsx_attr" -H 'content-type: application/json' --data-binary @-
```

The result contains ordinary editable TSX keyframes. Keep the source recording yourself to change the mapping later. A move after a pause glides for at most the final 100 ms by default. Set `glideMs` to change that window or use zero for steps. A release holds position, turns off `pressed` and returns pressure to zero. A press and release between video frames survive in the keys but may never appear in a frame.

## Replace just one stretch

A call accepts up to 32 takes and 65,536 points in total. Append a take to `takes` with its own `from`, `to` and `points`. All times including `ms` are milliseconds relative to the **same element start**. For a recording starting at 250 ms add 250 to each of its event times. The first point must land on `from`. Later takes win up to but excluding `to`, except at the end of the original recording. Dropping the last take undoes it. Changing the recording this way preserves the other recorded stretches. Writing the resulting attribute still replaces all its previous keys.

For one recorded MIDI controller use steps from 0 to 127. This example maps a controller to a half turn, redoing just 250–500 ms. Choose the port and controller in your recorder before passing its values to MOGA. This operation never opens devices.

```json
{
  "channel": "cc",
  "high": 180,
  "takes": [
    {
      "from": 0,
      "to": 1000,
      "points": [
        { "ms": 0, "kind": "cc", "value": 0 },
        { "ms": 500, "kind": "cc", "value": 127 }
      ]
    },
    { "from": 250, "to": 500, "points": [{ "ms": 250, "kind": "cc", "value": 63 }] }
  ]
}
```

## Apply a take to part of an existing animation

Use `apply_take` to change several numeric attributes in one edit. Inspect them first with `read_tsx`. This example moves one layer and changes another layer's vertical position while the pointer is down. Save the request as `edit.json` and run `node cli/moga.ts apply-take --project "$PROJECT" --input "$(cat edit.json)"`.

```json
{
  "path": "compositions/layers.tsx",
  "take": {
    "from": 250,
    "to": 750,
    "points": [
      { "ms": 250, "kind": "down", "x": 1, "y": 0 },
      { "ms": 650, "kind": "move", "x": 0, "y": 1 },
      { "ms": 750, "kind": "up", "x": 1, "y": 1 }
    ]
  },
  "targets": [
    { "element": "badge", "attr": "x", "channel": "x", "low": 100, "high": 200 },
    { "element": "title", "attr": "y", "channel": "pressed", "high": 90 }
  ]
}
```

Times are milliseconds from each element's own start. The take plays from 250 ms up to 750 ms, where the previous animation resumes. A move ending exactly at 750 ms shapes the approach. You may see two keys at a boundary so the value can jump there while preserving the motion on either side. Keep your original recording to try another mapping. One `undo` restores every target.

Choose each existing numeric attribute once. A constant can become keyframes. Cuts through linear moves and holds work, while a cut through another ease, a spring, a curve depending on neighbouring keys or an expression is refused. The take must fit every target. The number of points times the number of targets must be at most 65,536. If any target fails or the proposed composition cannot compile, nothing is written.
