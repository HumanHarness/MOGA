# Lossless frame preview

Run `pnpm verify:frame-preview` with Node and Java (`JAVA=<path>` when `java` is not on PATH). It checks `FramePreview.tla` with the repository's pinned TLC.

The model covers the macOS frame preview: the stage's RAM tier (`runtime/preview-frames.ts`), the checksummed disk tier with legacy Zstandard and MUP1 row-predicted files side by side (`ops/preview-rgba.ts`), and the manifests that `bake_status`, bake replies and progress events deliver (`ops/registry/bake.ts`, `core/preview-frames.ts`). Frame 1 keeps its address across the edit and frame 2 changes it. A file's name stands for its cold picture; `formal/bake-cache` checks that side of the claim against real renders.

TLC interleaves edits and undo, seeking, capture jobs pinned to either revision, pruning of any file, RAM eviction, two late manifests, two reads that finish after an edit, and paints of the playhead.

| Config     | Invariant                                     | Expected                                                                                                                                                  |
| ---------- | --------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Sound`    | `TypeOK`, `ShownIsCurrent`, `CoverageCurrent` | pass                                                                                                                                                      |
| `Backed`   | `CoverageBacked`                              | violated: a frame pruned after its manifest stays marked until a read fails or the next status replaces the manifest. The stage paints it live meanwhile. |
| `NoFilter` | `ShownIsCurrent`                              | violated: a manifest for another segment key is accepted                                                                                                  |
| `Relabel`  | `ShownIsCurrent`                              | violated: a finished read is stored under the frame now wanted                                                                                            |
| `Torn`     | `ShownIsCurrent`                              | violated: a file written in place is read without its checksum                                                                                            |
| `Blind`    | `ShownIsCurrent`                              | violated: a reader decodes MUP1 as plain Zstandard                                                                                                        |

`ShownIsCurrent` says that a painted picture is the cold picture of the current revision at that frame. `CoverageCurrent` says the play bar marks only frames addressed by the current revision. Both are safety properties: extra misses and live paints are allowed. An older build reading a MUP1 file was checked separately: its checksum passes, Zstandard rejects the MUP1 magic, and the frame is a miss.
