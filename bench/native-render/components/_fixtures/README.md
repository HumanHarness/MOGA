Test compositions for the native components. Copy them into a project that has the old m3e components (for example
`cp -r examples/sample /tmp/bt`) and compare: `bash bench/native-render/moga/parity.sh /tmp/bt chips 0 15 29`.
`badges` has no Chrome counterpart; it shows a template's own keyframes.

`promo-graded` is the sample's promo with two adjustment elements (one with `warm.cube`): copy it over
`compositions/promo.json` and `warm.cube` into `media/` of a copy of `examples/sample`, then run parity on frames 60
and 240.
