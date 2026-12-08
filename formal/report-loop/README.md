# Studio error reporting stays finite

A Studio error may queue one analytics report after the person opts in (studio/features/consent.tsx). If that operation fails, studio/log.ts keeps the failure in local diagnostics without queueing another analytics request. The model counts failed operations separately from retained diagnostics so a fix that drops local evidence also fails.

Run:

    TLA2TOOLS=/path/to/tla2tools-1.7.4.jar node formal/report-loop/check.mjs

The runner accepts the same pinned public TLC jar as formal/stage/check.mjs, including its default cached location. It needs Java and does not use the network. Expected: ReportGuard and ReportOptOut pass; ReportRecursive violates NoSelfReporting; ReportDropsLocalLog violates EveryFailureIsRetained.

The model follows one initiating error and bounds sends at two: enough to falsify at-most-once reporting. It assumes the pending attempt can resolve or fail; it does not prove request deadlines, Service Worker behavior, or the cause of any original failed operation. Independent errors may each report once.
