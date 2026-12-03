---
name: styles
kind: guide
description: The person names a look, medium or artist's manner - ink wash 水墨, watercolour, crayon picture book, paper cut-outs, pixel art, vaporwave, pop art, constructivist poster, woodcut, old photo, anime background. Read to turn the name into rules that hold still from frame to frame.
---

A style is rules about material, mark, colour and composition, not a filter. Code-made styles look cheap in two ways: plain vector shapes with a texture laid over them, and textures that crawl because they are drawn anew each frame.

## 1. Name the rules

Before drawing, write a short style sheet into your plan:

- **Material:** what the picture is made of (rice paper and ink, gouache on cut paper, crayon on paper, pixels, printed dots).
- **Mark:** how a shape is made (a loaded brush stroke whose edge is the contour, a scissor cut, crayon strokes with paper showing through, single pixels, halftone dots).
- **Palette:** a few exact colours with roles; set them as project tokens.
- **Composition habits:** empty space, flatness or depth, framing.
- **What it is not:** "ink wash is not vector shapes with a grey fill", "pixel art has no anti-aliasing".

For an artist or studio, take the features (palette, mark, composition), never their artworks, characters or logos.

## 2. Hold still

- Texture is drawn once: paper fibres, stroke jitter, crayon grain, halftone offsets are generated on load (seeded) and kept.
- Texture belongs to the object (it moves with it); paper grain belongs to the page (it stays while things move over it).
- A deliberately "boiling" hand-drawn line switches between 2–3 stored versions every 2 frames, never fresh noise each frame.
- Where the look needs paper, brushes or pixels, draw it in a code layer (canvas: `globalCompositeOperation` multiply for ink and paper, screen for glow); a picture from `media/` used as a texture works too. Plain layers carry flat styles (paper cut-outs, posters, pop art) well with shapes and tokens.

## 3. The subject reads first

A style never rescues a subject nobody can name. Draw each named thing (koi, pine, pavilion, dog) as a plain silhouette from real proportions, check it small (about 200 px wide) and only then build it from strokes. Natural forms are irregular: mountains are not triangles, trees fork and taper. Keep each named object large enough to read.

## 4. Recipes

| Style                     | Rules                                                                                                                                                                                                                                                         |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Ink wash 水墨             | warm rice paper (~#F2ECDE) with fixed fibres; ink in about five tones multiplied onto the paper; tapered pressure strokes with dry-brush breaks; soft bleed on wet strokes; big empty areas; at most one small vermilion seal; far ranges as pale flat washes |
| Watercolour, picture book | paper texture; washes darker where pigment pools at the edge; soft blooms; wobbly outlines in a darker tone; warm palette; big simple shapes                                                                                                                  |
| Crayon, coloured pencil   | strokes of many thin lines with paper showing; hatching one way; colour built in layers; outlines slightly broken                                                                                                                                             |
| Paper cut-outs            | flat painted sheets with slightly irregular scissor edges, faint brush texture, a soft pinned drop shadow; bold colours on off-white                                                                                                                          |
| Pixel art                 | draw on a true low-res canvas (e.g. 320×180) and scale up by a whole number with `image-rendering: pixelated`; ≤ 16 colours, dithering instead of gradients; hero sparks 2–3 px and the brightest colour                                                      |
| Vaporwave, synthwave      | hot pink, violet, cyan, mint and peach on purple-black; a striped low sun; a perspective neon grid; chrome type; light scanlines that never hide text                                                                                                         |
| Pop art, comic            | thick black outlines, flat primaries, Ben-Day dots on a fixed grid, burst shapes, action lines, slanted bold letters with a drop shadow                                                                                                                       |
| Constructivist poster     | red, black, cream; diagonals at 30–45°; wedges, circles and bars; bold sans capitals on the diagonal; print grain; decisive mechanical motion                                                                                                                 |
| Woodcut, engraving        | cream paper, black hatching that follows the form, cross-hatching for shadow, a little sepia                                                                                                                                                                  |
| Anime background          | big soft cumulus with painted edges, warm-to-cool sky, lit cloud undersides, layered foliage strokes, gentle drift only                                                                                                                                       |
| Old photograph            | warm monochrome, lifted blacks, soft vignette, fixed grain unless flicker is wanted                                                                                                                                                                           |

## 5. Check

`look` at a frame beside the style sheet: material, mark, palette and composition all there? `look` over a short stretch: does texture stay put? The type fits the style and stays readable.
