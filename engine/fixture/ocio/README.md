# Colour configuration fixtures

Portable OpenColorIO configurations for MOGA's colour configuration work
([decision](../../../docs/decisions/colour.md#ocio)). Each version is a folder that holds every file its config names,
so it reads the same on any machine with nothing installed.

- `mini-v1/` — a small OpenColorIO 2.1 config: scene-linear Rec.709 as its reference, ACEScg (matrix), a camera Log
  (`LogCameraTransform`), Cineon's curve as a formula (`LogAffineTransform`) and as a 64-entry `.spi1d` over codes
  -0.125 to 1.125, sRGB and gamma 2.2 encodings, an ASC CDL in both styles, a clamping range, a data space, a space
  made of a built-in transform (OpenColorIO's ACEScct, unusable until #2007 built it), and an sRGB display whose view
  transforms read a 9-point 3D `.cube` tetrahedrally and trilinearly. Its search path comes from an environment variable the config defines itself.
  - `luts/` are written by [`make-luts.py`](make-luts.py) (`python3 make-luts.py --check` compares them).
  - `reference.json` is OpenColorIO 2.6.0's own conversion of 15 colours through 21 pairs of spaces and, under `views`,
    six displays and views (DisplayViewTransform, two of them with a look added in memory: #2006), with the SHA-256
    of every file it read, written by [`reference.py`](reference.py) (see its header for the pinned install).

- [`builtins.py`](builtins.py) wrote `builtins.json`: OpenColorIO 2.6.0's own conversion of 18 colours through each
  built-in transform MOGA has, forward and inverse
  ([decision](../../../docs/decisions/colour.md#ocio-builtin), ACES 2.0 output transforms
  [here](../../../docs/decisions/colour.md#ocio-aces2)). It needs no files: the styles are built in code.

A fixture's existing spaces, views, looks and files are never edited in place: the references would no longer be
OpenColorIO's figures for them. Change one as a new version (`mini-v2/`) with its own `reference.json`, and keep the old
one for as long as a test names it. A space or role may be added (as `ACES2065-1` and `aces_interchange` were for the
working space, #2003): run `reference.py` again, and only the config's hash in `reference.json` may change.
