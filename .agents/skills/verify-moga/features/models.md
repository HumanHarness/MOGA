# 3D models: import a model file and draw it in a composition

## Sub-features

- `import_file <name> --data … | --path …`: a `.glb`, `.gltf`, `.obj`, `.stl`, `.fbx` or `.ply` goes under `media/` as kind `model`; an OBJ's `.mtl` and a `.gltf`'s `.bin` come in beside it as `model-part`. `list_media` lists models with kind `model`.
- `add_model <composition> <media/x.glb>`: a model element in a box (default: centred, 70 % of the frame high), with `rotateX/Y/Z`, `spin`, `zoom`, `fov`, `light`, `color`, `clip`, `rate`, `start`.
- A model file on its own: `look`, `still`, `timeline` with `asset: media/x.glb` show it on a 12 s turntable. The Studio's library lists it under 素材 · 3D 模型 and opens it in a tab that plays that turntable.
- Lint: `model/empty` when an element names no file or has no box.

## How to get to it (user POV)

A person drops a `.glb` on the library (or 添加素材 → files) and opens it to see it turn; they ask the agent to put it in the video. The agent calls `import_file`, then `add_model`, then keyframes `rotateY` or sets `spin`.

## Driving it with verify-moga

```bash
node cli/moga.ts import_file --path /abs/Duck.glb --project $RUN/project
node cli/moga.ts add_model teaser media/Duck.glb --spin 30 --project $RUN/project
node cli/moga.ts still teaser 1 --project $RUN/project
node cli/moga.ts still --asset media/Duck.glb 2 --project $RUN/project
```

Proof: the still shows the model inside its box, and two stills at different times show it turned. `test/model.test.ts` builds a GLB, OBJ and STL by hand and checks colour, box and frame order.

## Gotchas

- three.js is a dependency the stage page loads from `node_modules/three` through an import map (`runtime/stage.html`); the web version's build bundles it.
- On the web version media reaches the stage as `data:` URLs, so a `.gltf` or OBJ that reads files beside it loses them there: prefer `.glb`.
- Models are fitted by their bounding sphere, so a long thin model looks small: raise `zoom`.
