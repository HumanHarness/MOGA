# Scripted keyframes on one letter

## Sub-features

Preview, apply, regenerate, undo and detach one source for multiple numeric properties.

## How to get to it (user POV)

Use the local CLI in a private copy. The operation is under evaluation. Check that neither the in-app agent nor an outside MCP client can discover or run it. Hub access also stays closed.

## Driving it with verify-moga

In the isolated project create `compositions/jump.tsx` with this content.

```tsx
export default (
  <Composition id="jump" width={1280} height={720} fps={30} duration={3}>
    <Text id="letter" text="J" start={0.5} duration={2} y={540} scaleY={1} size={100} color="#000000" />
  </Composition>
);
```

```sh
jump() { node cli/moga.ts keys_from_script --project "$RUN/project" --json --path compositions/jump.tsx "$@"; }
script='{"version":1,"id":"jump-1","element":"jump/letter","from":0.2,"to":1.2,"params":{"height":160,"stretch":0.12},"outputs":{"y":{"expr":"t => { const u = t - 0.2; return 540 - height * 4 * u * (1 - u); }","tolerance":0.25},"scaleY":{"expr":"t => 1 + stretch * 4 * (t - 0.2) * (1.2 - t)","tolerance":0.002}}}'
jump --script "$script" > "$RUN/evidence/preview.json"
jump --script "$script" --mode apply --before "$(jq -r .before "$RUN/evidence/preview.json")"
jump --id jump-1 --params '{"height":240}' > "$RUN/evidence/higher.json"
jump --id jump-1 --params '{"height":240}' --mode apply --before "$(jq -r .before "$RUN/evidence/higher.json")"
node cli/moga.ts undo --project "$RUN/project"
```

The first preview leaves the project untouched. Both outputs sample local frames 6 through 35. At frame 36 the letter lands at 540 px with scale 1. The second preview shows a change in position only. Undo restores the first height and both sets of keys. Move the landing key in the file. Preview again and check that a conflict blocks both writes. Preview and apply with `--id jump-1 --detach` to keep the manual change and remove the source. Undo restores the association.

Replay `node scripts/tests.ts fast test/keys-from-script.test.ts` for engine comparisons, non-integer fps, repeated ids and refusals.

## Gotchas

### Controlled comparison before tool admission

Give each run a clean copy of the same letter, the same formulas and the same sequence of changes. Compare direct TSX edits, a Null with controls read by `prop()` followed by `control_bake_target` and `bake_control`, and the candidate CLI. Start on the composition clock for all three. Repeat with the half-second start and record unsupported cases. Check every frame against the formula, the landing and the frames on both sides, then change the height, move the start, edit the landing, regenerate, undo and reopen. Count lost edits and failures before comparing token use, time, key counts and file bytes. Keep the per-frame holds (`tolerance: 0`) as a reference. Record subframe differences separately. Agent and MCP access needs a winning comparison and Vain's approval.
