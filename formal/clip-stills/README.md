# Clip stills

Run `node formal/clip-stills/check.mjs` from the repository root. A slot switches between
two sources or closes. Its middle takes eight positions at two grid steps.
An outstanding request owns one decoder until it settles, including after cancellation.
Weak fairness assumes the decoder eventually answers. The model checks that a response
from another source cannot become visible and that the decoder is returned.

Times use centiseconds. The final timestamp of the first source (13) lies between
grid points. Average requests 13 instead of 17 at position 18 on the second source.
Alias gives the same cache key to positions 16 and 18 across the frame at 17.
Floor rounds it down. Stale displays a late answer on another source.
Leak retains the decoder after cancellation. Each is an expected counterexample.
The model abstracts packet reading, pixel decoding and cached stills. The integration
tests cover packet order and the actual decoded colour. If packet probing fails,
the duration and reported rate can only estimate the time of the final picture.
