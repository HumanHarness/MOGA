---
name: verify-media-quota
description: Model-check that a large media file in a live-synced project never takes a space past its quota, never leaves the room naming bytes the cloud lacks, never syncs half without saying why, is never lost when a device drops its copy, and is never exported from its proxy. Use when a change touches putChunk or the sweep in hub/projects.ts, keepRoomBytes or link in hub/space.ts, the bytes step of RoomCore in hub/room.ts, flush's upload in ops/live-copy.ts, ops/media-state.ts, the web version's media cache, or proxies, or when a file shows 缺失 on one device and 空间不足 on another.
---

# Verify media against the quota

One file F of 2 units, a space of 3 with 2 used, device A uploading, device B a browser. `formal/media/MediaQuota.tla` is the design in [docs/decisions/sync.md#media-quota](../../../docs/decisions/sync.md#media-quota); each constant turns one guard off.

## Run

```
node formal/media/check.mjs        # or: pnpm verify:media
```

Needs `java`; TLC comes from `formal/tlc.mjs` (downloaded once, sha256 checked). Under 10 seconds. Each config prints `ok` or `DIFF` against `EXPECT` in `check.mjs`; exit 0 when all match.

| Config             | Turns off                                                                                        | Expected                                                                       |
| ------------------ | ------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------ |
| `MediaQuota.cfg`   | nothing (with fairness)                                                                          | every rule holds, and `Arrives`: once there is room, F reaches the cloud and B |
| `Before.cfg`       | the code before the design: no reservation, no word to the room, the sweep takes unlinked chunks | `WithinQuota` broken                                                           |
| `NoReserve.cfg`    | the reservation                                                                                  | `WithinQuota` broken                                                           |
| `Silent.cfg`       | the refusal on the entry                                                                         | `NoSilentHalfSync` broken                                                      |
| `NoSweepGuard.cfg` | the sweep leaving reserved chunks                                                                | `NoDangling` broken                                                            |
| `NoEvictGuard.cfg` | dropping a copy only when the cloud has it whole                                                 | `NothingLost` broken                                                           |
| `ProxyExport.cfg`  | refusing to export from a proxy                                                                  | `NeverExportProxy` broken                                                      |

## When the code changes

Keep the actions next to the code they stand for: `AReserve` (the reservation call before `uploadFile`), `ASends` (`putChunk`), `ACommits` (the room's `bytes` step), `Sweeps` (`sweepChunks`), `AOffloads`/`BEvicts` (the web cache and "free up space"), `BExports` (render and export). A new guard gets a constant and a config that shows what breaks without it.
