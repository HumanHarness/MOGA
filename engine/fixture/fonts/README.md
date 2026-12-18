# Font fixtures

- `noto-color-emoji-subset.ttf`: Noto Color Emoji (Google, SIL Open Font License 1.1, `OFL.txt`), the COLRv1 face of
  `@fontsource/noto-color-emoji` 5.3.4 (`files/noto-color-emoji-emoji-400-normal.woff2`) cut down to 😀 🎉 ❤ 🇩🇪 ⚠ with
  fontTools: `python3 -m fontTools.subset <that woff2> --text="😀🎉❤🇩🇪⚠" --layout-features='*' --output-file=noto-color-emoji-subset.ttf --flavor=`.
  🇩🇪 lays a soft-light wave over its stripes; ⚠ masks a layer by another (composites, `src/colr.rs`).
- `cbdt.ttf` and `svg.ttf` are original test faces made with fontTools FontBuilder for #1947. Each maps space and 😀
  with empty outlines. Only glyph 2 (😀) has artwork, a red square stored as a one-pixel PNG in a format 17 CBDT
  strike or as a rectangle in an OpenType-SVG document. Register each separately as Fixture Emoji in fonts/fonts.css.
