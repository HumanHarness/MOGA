# Creative studies for feature/wgpu

[Tracking issue #1265](https://github.com/HumanHarness/MOGA/issues/1265) · First tested against `9ac6ed0b`.

Can someone perform a gesture once, explore several directions and recover exactly what they liked? These are independent experiments with synthetic data. Open the linked HTML files locally with their siblings in place. Reloading clears the experiments. The pages have no network or device dependencies. They do not read or change your projects.

## Try the interactions

| Issue                                                     | Open locally                               | What to try                                                                                                                  |
| --------------------------------------------------------- | ------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------- |
| [#1276](https://github.com/HumanHarness/MOGA/issues/1276) | [Four directions](compare/index.html)      | Align by title entrance. Focus with 1–4, return with Escape and solo a direction. D has no marker.                           |
| [#1277](https://github.com/HumanHarness/MOGA/issues/1277) | [Combine parts](merge/index.html)          | Bring B's camera rig, move C's text and preview before creating another direction. The sentence parser uses a fixed grammar. |
| [#1273](https://github.com/HumanHarness/MOGA/issues/1273) | [Demonstrate a change](gesture/index.html) | Draw a path or tap a rhythm. Preview and attach it to the draft without editing the composition.                             |
| [#1270](https://github.com/HumanHarness/MOGA/issues/1270) | [Record a performance](input/index.html)   | Revise seconds 1–3. Switch between takes at a shared instant and adjust amplitude.                                           |
| [#1271](https://github.com/HumanHarness/MOGA/issues/1271) | [After Rain](music/index.html)             | Change the frame rate and compare the PCM fingerprint. Move the onset by one sample, audition and save the WAV.              |

## Inspect the models

| Issue                                                     | Study                                    | What to check                                                                                                                  |
| --------------------------------------------------------- | ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| [#1266](https://github.com/HumanHarness/MOGA/issues/1266) | [Solver](solver/)                        | Fixed steps, bounded checkpoints and replay after changing an impulse.                                                         |
| [#1268](https://github.com/HumanHarness/MOGA/issues/1268) | [Two shader inputs](shader/)             | CPU and WebGL reference pixels, orientation, alpha and bounds. The wgpu filter still has its original bindings.                |
| [#1269](https://github.com/HumanHarness/MOGA/issues/1269) | [Points from paths and meshes](spatial/) | Track stable indices through a transition to a hand-authored triangular OBJ.                                                   |
| [#1272](https://github.com/HumanHarness/MOGA/issues/1272) | [Recall a judgement](feedback/)          | Resolve, reopen, adopt a different version and recover evidence from the one the person actually judged.                       |
| [#1274](https://github.com/HumanHarness/MOGA/issues/1274) | [Independent directions](fork/)          | Try four edits, choose A and branch again from an earlier B. Other directions keep their feedback without an inferred verdict. |

## Reproduce

From this directory, with Node 26 and rustc available, run the following commands. The last check needs the normal MOGA dependencies installed at the project root.

```sh
node check.mjs
node feedback/example.mjs
node spatial/check.mjs --svg > /tmp/creative-points.svg
node shader/check.mjs --html > /tmp/creative-pixels.html
node recall.mjs
```

The recall check copies the TSX fixture into a disposable project, changes spacing with the MOGA CLI and reads it through MCP. It verifies the reported source against the file and retains snapshots by content hash in memory. A simulated positive verdict refers to the 32 px gap even after a change to 20 px. The experiment owns this lookup. It does not test persistence in #1223 or change the targets in #1231.

## Handoffs

- The gesture and performance studies ask different questions. A feedback demonstration illustrates an edit. Recording a performance preserves input timing for use by Controls.
- Compare, combine and fork use separate fixtures. Before wiring them together, carry the direction and exact version through comparison, validate dependencies against that version, then create a new direction. Adopting one should never mark all the others bad.
- Resolve feedback separately from explicit judgements. A person chooses whether to keep an Example, propose a rule or write a Note.
- The planned controls and expressions, #1214, #1223, #1231, #1233 and the #1259 mixer remain with their respective owners. No new operation, TSX syntax, file format, release requirement or Studio behaviour is introduced here.
