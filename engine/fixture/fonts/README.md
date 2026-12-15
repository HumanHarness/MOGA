# Font fixtures

- `noto-color-emoji-subset.ttf`: Noto Color Emoji (Google, SIL Open Font License 1.1, `OFL.txt`), the COLRv1 face of
  `@fontsource/noto-color-emoji` 5.3.4 (`files/noto-color-emoji-emoji-400-normal.woff2`) cut down to 😀 🎉 ❤ 🇩🇪 ⚠ with
  fontTools: `python3 -m fontTools.subset <that woff2> --text="😀🎉❤🇩🇪⚠" --layout-features='*' --output-file=noto-color-emoji-subset.ttf --flavor=`.
  🇩🇪 lays a soft-light wave over its stripes; ⚠ masks a layer by another (composites, `src/colr.rs`).
