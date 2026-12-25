# Marketplace preview lifecycle

Run `node formal/market/check.mjs` from the repository root with Node 26 and Java.
The formal CI matrix discovers this entry through `scripts/changes.ts`. Set
`SEED` to replay one sequence. The defaults are 2296 and 2293, 512 steps each.

The controller in `studio/features/market-stage.tsx` owns one item per mount.
A load resets its outstanding draw and latest pending seek. A web layer sends
the load sequence and a monotonically increasing frame request. A reply for
another load or another request cannot finish the current draw. A request alone
still identifies a shown reply from an older engine page. The phone app plays the
same page from its own files, tagged alike; the desktop's engine draws natively and
its frames carry no tag. A failure stops playback.
Changing theme after failure waits for the replacement view to say hello.
Disposal drops late HTML and message callbacks.

The harness runs controller and engine message code with fake signals, time,
WebView and engine. It covers successful and failed replies, repeated loading,
seeks, same-name package switches, release and recovery. It also checks package
queries, nested imports and fonts. A small relative icon import stands in for
the m3e-ui files from c4602a14 so shallow CI checkouts need no other commit.

TLC checks up to three loads per mount. Outstanding replies can arrive in any
order. Guarded checks all four invariants. Released also holds before the fix.
Current, Stopped and LateHtml deliberately disable the guards to reproduce
the stale reply, running timer and post-disposal write from afb68bf35.
The model abstracts HTML delivery as an independent callback. The tests cover
individual frame requests within a load. Neither exercises NSH rendering,
HTTP cancellation, Wasm, a browser or GPU resources.
