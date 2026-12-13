# Sampling element positions on a shape outline or a mesh

## Sub-features

- Scatter repeatable positions by outline length or mesh area.
- Pick a range of point indices and apply a transform after sampling.

## How to get to it (user POV)

Run `moga sample-points` in a project or ask an agent to call `sample_points`.
Use the positions to arrange elements or give them keyframes.

## Driving it with verify-moga

With the isolated project from [verify-moga](../SKILL.md), use the same input over CLI, HTTP and MCP.

```sh
input='{"kind":"path","source":"M0 0 L120 0 L120 90 Z","count":3,"seed":7}'
node cli/moga.ts sample-points --project "$RUN/project" --input "$input"
curl -s -X POST "http://127.0.0.1:$PORT/api/ops/sample_points" -H 'content-type: application/json' -d "$input"
```

Call `run` with `{"name":"sample_points","input":…}` over MCP, or call `sample_points` directly with
`MOGA_MCP_TOOLS=all`. Check that all three results give the same three points, numbered 0–2. The first
point is on the vertical segment at x = 120. The operation reads no files and changes no project state.

### Move the same elements to a mesh

Export a triangulated OBJ with Y up. Pass its text as `source`. Try a single triangle first.

```sh
node cli/moga.ts sample-points --project "$RUN/project" --kind obj --count 3 --seed 7 \
  --source 'v 0 0 0
v 1 0 0
v 0 1 1
f 1 2 3' --matrix '120,0,0,320,0,-120,0,180,0,0,120,0'
```

The matrix scales and places the triangle in a 640 × 360 composition, flipping Y for screen coordinates.
Check that x is between 320 and 440, and y + z is about 180. Repeat with `--offset 1 --count 1` to get
only the second point. Use `index` to match each point to the corresponding index on the first outline.
For each element, use its two positions as keyframes for x, y and z. In TSX, for example, set x with
`set_tsx_attr` using `{[{ at: 0, value: 120 }, { at: 1, value: 360 }]}` if that point moved from 120 to 360.
Read the composition back with `read_tsx`. The keyframes remain editable. The last test in
`node --test test/sample-points.test.ts` exercises this with actual sampled values.

## Gotchas

- The path input supports one M, explicit L segments and an optional final Z with space-separated coordinates.
  Curves require conversion to straight segments first.
- Sampling weights are local lengths or triangle areas. The matrix is applied afterward, so changing it leaves
  point identity intact. Reordering faces can move points.
- The operation accepts up to 1,048,576 characters of inline text and 10,000 points per call. Shell argument
  limits may be smaller. Use HTTP for larger inputs. OBJ materials, UVs and normals are ignored.
- A four-vertex face, a face naming a missing vertex or a zero-area triangle must fail without partial results.
