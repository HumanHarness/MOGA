---
name: component
description: Reuse parameterized TSX content across compositions and maintain a 0.x component during conversion.
---

## Reuse TSX content

1. Check the project's TSX files and installed packages for a definition you can use.
2. For a new definition, write `components/<name>.tsx`. Declare `export const params` and default-export a
   function that returns MOGA elements. For a whole sequence, reuse a composition from `compositions/`.
3. Import the file at the top of the composition, for example `import Badge from '../components/badge.tsx'`.
   Place `<Badge id="first" />` and `<Badge id="second" />` with distinct ids. Set values and keyframes on each
   placement. Use `put_composition` with `tsx` for the composition and `look` to check both placements.
4. Use `<Html>` when the content needs a browser. A TSX definition that draws MOGA elements needs no DOM class.

## Converting a 0.x project

Run `convert_project` on a copy. A verified original can use a native translation. A locally edited definition
travels with its schema as an HTML page. Inspect the report and compare each placement with `look` at the same
times, including keyframes and holds. Use `undo` if the result differs. Keep the old package for recovery.

Use `search { kind: "component" }` to find definitions by tag, parameter or import path. Use the returned
`ref` with `lookup` or the exact `name` with `read_item component <name>`. Old tags still expose their
schema and package metadata. `look { component: "../components/badge.tsx", t: [0, 1] }` previews the exact import returned in `from`. Use `still` with the same arguments for individual PNGs. Old packages use their tag. For new work, define reusable TSX content
as above. A component's source lives in the project. A placement's values and keyframes live in its composition.
