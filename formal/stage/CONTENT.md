# Preview content lifecycle

`StageHello` owns the outer stage handshake and recovery. `StageContent`
starts with painted content and checks the inner stage. The requested revision,
visible content, and mounted code frame are separate facts; an already-painted
revision need not disappear just because a newer document was requested.

| Stage load        | Effect                                                                                                                                                                                                                                                      |
| ----------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Preparing         | Read and compile the document, load components and lookup tables. Keep the previous view.                                                                                                                                                                   |
| Prepared          | The current request has the resources needed to install. Verify its request ticket again.                                                                                                                                                                   |
| WaitingFirstPaint | A compatible edit (element timing, transform or a keyed value painted by the current view) reuses its mounted elements and code frames; structural replacement retires the old view and mounts the new one. Only the current request may complete its load. |
| Showing           | A completed paint represents the installed revision; an older callback cannot claim the stage.                                                                                                                                                              |
| Failed            | Report failure only for the current request, without marking that request shown.                                                                                                                                                                            |

The model splits structural replacement into retirement and first paint, which
are separate resource and visibility events. It permits a structural change to
leave a blank while the new stage initializes; a compatible edit must not
remount. The model does not establish time bounds or iPad memory behavior.
The host's ticket follows a request before document fetch, and the runtime's
`StageLoads` also guards work after that fetch. Neither uses the play clock as
request identity. `CodeFrame.dispose()` owns stopping frame work on retirement.

Run `pnpm verify:stage`. The three negative controls intentionally allow stale
paint, remount a compatible update, or retain a retired frame. The checker must
reject each control under its named invariant and accept the guarded model.
The host verifies document and resource compatibility in `onlyPaintValues`. Browser tests separately verify what appears and what remains mounted.
