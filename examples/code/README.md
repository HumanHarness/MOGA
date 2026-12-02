# Code layers

One composition, `code`, with a code layer per way of driving one (ADR 0010):

| Scene       | Page                                               | Drive   |
| ----------- | -------------------------------------------------- | ------- |
| `orbit`     | a three.js torus knot that sets `window.seek(t)`   | seek    |
| `particles` | a canvas particle burst on `requestAnimationFrame` | clock   |
| `dots`      | four dots on a CSS `@keyframes` animation          | adapter |

`media/three.module.min.js` is three.js r170 (MIT, `media/three.LICENSE`), loaded from the project as
`/media/three.module.min.js`. Try `node cli/moga.ts still code --t '[2,6,9.5]' --project examples/code`.
