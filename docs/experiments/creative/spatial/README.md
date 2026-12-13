# Path and mesh points · #1269

A motion author needs to scatter points once, move them together or individually, and seek to any frame without losing which point is which. Keep modeling in Blender.

Run here with Node 24. No packages, display or GPU required.

```sh
node check.mjs
node check.mjs --svg > /tmp/moga-spatial.svg
node --input-type=module -e "import {frame} from './study.mjs'; console.table([0,32,60,90].map(n=>({frame:n,...frame(n)[7]})))"
```

The SVG shows four frames of a diamond outline dispersing onto a rotating gem. Each circle keeps its `data-index` through depth sorting. The last command follows one point.

- `path(d)` accepts one absolute `M`, explicit `L` segments and optional final `Z` with space-separated coordinates. It samples the outline. Curves and fills are outside this study.
- `obj(text)` reads triangle faces with positive, already declared vertex indices. For a Blender mesh, triangulate on export, choose Y up, and disable UVs, normals, colors and materials. The included `gem.obj` is a hand-written fixture. No external files, textures, animation or editing. Object names, smoothing and groups are ignored.
- `scatter(parts, count, seed)` selects by local length or area, then samples along a segment or inside a triangle using square-root barycentric weights. It rejects empty and degenerate geometry. The seed, index and random lane follow the emitter in `engine/src/format.rs`. Counts from 0 through 10,000 preserve the earlier indices and coordinates for unchanged input. Reordering faces can change correspondence.
- `transform(points, matrix)` applies a row-major 3 × 4 affine transform after sampling. This preserves identity under motion. Nonuniform scaling changes density in world space. The example rotates, flips Y to screen coordinates and projects orthographically. Depth controls circle order, size and color.

The checks cover unequal segment lengths and triangle areas, centroids, containment, malformed inputs, transforms, repeatability and out-of-order seeks. This is a standalone CPU study. The current `Instances` reads a particle's 2D position and index. Using it would require a point source and projection before drawing. No changes to MOGA.
