# Grading: adjustment elements

## Sub-features

- `add_adjustment <composition>`: exposure, contrast, saturation, temperature, tint, curve, a `.cube` LUT (copied to `media/luts/`) and lutMix; `at` places it in the element list (default: on top).
- Keyframes on any grade number (`edit_elements … keyframes`), `opacity` as the mix.
- Lint `adjustment/code-beneath`: a code element under a grade does not show.

## How to get to it (user POV)

A person asks the agent for a look ("warmer, crush the blacks, put this LUT on it") and judges it in the Studio preview; the agent calls `add_adjustment` over MCP. The CLI and HTTP take the same operation.

## Driving it with verify-moga

```bash
node cli/moga.ts add-adjustment teaser --exposure 0.3 --contrast 0.2 --temperature 0.25 --lut /abs/look.cube --project $RUN/project
node cli/moga.ts still teaser 1 --project $RUN/project   # graded frame
```

Proof: look at the still beside one without the element (or with `opacity` 0); the elements after the adjustment element are unchanged. `test/grade-render.test.ts` compares a painted frame with `gradePixel` and checks a keyed change lands on its frame.

For a motion-blur check, open the Marketplace project `kiko-promo-film` and seek to frame 145 of `promo`. The moving image columns show vertical streaks in Full and Fast and sharp edges in Off, both paused and playing. The stationary headline stays sharp.

## Gotchas

- Needs Chromium 157+ (HTML-in-Canvas). A WKWebView preview (the Mac app) shows an approximation without the LUT; renders are exact.
- A 1D `.cube` is refused: use `curve`.
- The element has no box (no x, y, w, h): it grades the whole frame of its composition.
