# 0005 TypeScript everywhere, Effect for the render pipeline

Status: accepted. Supersedes the Effect part of 0004.

## Context

Vain wants a real render pipeline (background renders, progress, cancellation, fast repeated previews) and asked
whether Effect fits better. Effect's value (typed errors, typed resources and requirements) only shows with
TypeScript, and most of MOGA was plain JavaScript.

## Decision

1. **All code is TypeScript** with `strict` on (`tsc -p tsconfig.json` for Node, kernel and stage;
   `tsc -p app/tsconfig.json` for the Studio). There is still no build step for anything but the Studio:
   - Node (≥ 22.18) runs `.ts` directly; imports name the `.ts` file; only erasable syntax
     (`erasableSyntaxOnly`, `verbatimModuleSyntax`): no enums, namespaces or parameter properties.
   - The stage page loads `runtime/runtime.ts` as an ES module. The stage server strips the types on the way
     out with Node's `stripTypeScriptTypes`, cached by mtime. Kernel and stage share `core/types.ts`.
2. **Effect 4 in the render pipeline only** (`ops/render.ts`, DP4). The design lint enforces it with
   `axiom/package-scope` (`effect` and `playwright` only in DP4, the MCP SDK only in DP6).
   - Stage pages and ffmpeg encoders are `acquireRelease` resources in the job's scope: they close on success,
     failure and cancellation.
   - Workers run with bounded concurrency (`Effect.forEach`, `concurrency: n`); a crashed page is retried once on a
     fresh page and resumes where it stopped.
   - Errors are a tagged `RenderError`. The rest of the code sees plain promises (`renderer.run`, `video`, `stills`)
     or jobs.
3. **Frame cache.** Each frame's key hashes what is on screen at that frame: the live scenes' content, scene-local
   frame, transition state, theme, pixel scale and the stage code, plus each file a layer names (picture, clip, LUT,
   a kept site's page or fonts) by its size and age, and each project component a scene draws by its built code and
   its props' defaults (ops/frame-keys.ts): editing a component re-renders only the frames it shows on. Editing one scene re-renders only the frames
   where it is visible; moving a scene in time reuses its frames; a hold is rendered once.
4. **Background jobs.** `render` and `preview` take `background: true` over MCP and HTTP and return a job.
   `jobs` lists or waits, `cancel` interrupts (pages close, the encoder is killed, cached frames stay).
   Progress goes out as `job` events on the existing `/api/events` stream. The CLI always waits.

## Measured (this machine, 1080p teaser, 320 frames)

|                                        | before | now                                  |
| -------------------------------------- | ------ | ------------------------------------ |
| preview of one 80-frame scene, cold    | 2.5 s  | 2.4 s                                |
| same preview again, nothing changed    | 2.5 s  | 1.0 s (0 frames rendered)            |
| full render, cold                      | 10 s   | 10.8 s                               |
| full render after editing the end card | 10 s   | only the end card's frames re-render |

## Consequences

- Two programming styles: Effect inside DP4, plain async elsewhere. The boundary is one file and lint-enforced.
- `out/cache/frames` grows with every distinct frame; delete it freely.
