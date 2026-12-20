# Marketplace layer review at afb68bf35

Compared with 94a28ed30. Run from the repository root with Node 26 and the imported
c4602a14 Git object for the m3e-ui fixture.

```powershell
$env:MOGA_FILE_MANAGER='off'
$env:MOGA_NSH_HOOK='off'
$env:SEED='2296'
node --test formal/market/review.mjs
Set-Location formal/market
foreach ($case in 'Released','Stopped','Current','Guarded') {
  java -XX:ActiveProcessorCount=1 -Xmx96m -cp "$HOME/.cache/moga-tla/tla2tools-1.7.4.jar" tlc2.TLC -workers 1 -config "$case.cfg" MarketStage
}
```

Seeds 2296 and 2293 each exercised 512 operations. Five tests passed and three
TODO assertions reproduced the following findings. TODO failures do not change
the Node exit code.

- A frame rejects after the theme changes. The engine-stage message listener
  attaches seq only to load errors. ItemStage accepts the earlier frame error
  and replaces the new Player with the failure view. Tie frame errors and shown
  replies to their request and invalidate outstanding work on reload.
- After a current frame fails, failed changes but ready stays true. The interval
  belongs to ItemStage, which still displays the failure view. Stop its clock
  and clear drawing and pending on failure.
- Cleanup drops the WebView reference. Delayed fetch answers send nothing and
  timers stop on disposal. A late HTML completion still sets the old content
  signal. No cross-mount corruption was demonstrated. Scope.run restores window
  context and does not check disposal.

TLC 1.7.4 verifies Released. Stopped fails on Loaded, Error. Current fails on
Loaded, Theme, Error. Guarded checks a proposed generation guard and timer stop
in the model only. The bound is three loads per mount. Disposal abstracts away
the old view. The model does not check HTTP cancellation or GPU resources.

The harness executes TypeScript fragments with mock signals, clock, WebView and
engine. It checks Home and /p/open query forwarding, nested Icon imports,
Saira bytes, missing font isolation, and legacy and desktop routing. It does
not run NSH, the HTTP handler, Wasm, a browser or a GPU. CPU topology was busy.
The reported signed-out dot-field UAT result was not rerun.

Git merge-tree with 7976f2403 was clean. Its preview-stage HTML guard does not
cover ItemStage. The 2afaeaaac tree preserves frame/shown and adds playId
to play/time/ended, which this clock does not use. Its native stage.rs load
arm conflicts with the baseline. Retain both self.refused = None and (seq, url)
parsing during integration. No product merge was performed.
