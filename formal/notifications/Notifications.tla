--------------------------- MODULE Notifications ---------------------------
\* Studio operation refusals and notification localization (i18n):
\* Every user action in the Studio (schema validation in ops/registry/coerce.ts,
\* read-only guard in ops/live-sync.ts, TSX/JSON operation refusals in core/ and
\* ops/registry/, HTTP transport in server/http.ts, opFailed hook in
\* studio/features/read-only.tsx, and caller error handlers using errorWords in
\* studio/features/error-words.ts + tell/tellOnce in studio/store.ts) either:
\*   - succeeds and updates the document, OR
\*   - refuses atomically, carrying a code from the closed finite set FiniteCodes,
\*     and displays a localized notification (never raw English, and never
\*     overwriting a read-only action toast with a plain toast).
\*
\* Fault-injection constants prove each invariant catches its bug class:
\*   CodeSchema          FALSE -> schema failure throws raw uncoded Error
\*   PreserveCode        FALSE -> backend drops Refusal.code with new Error(r.why)
\*   UseErrorWords       FALSE -> Studio caller bypasses errorWords(e)
\*   KeepReadOnlyNotice  FALSE -> caller catch overwrites read-only action toast
EXTENDS Naturals

CONSTANTS CodeSchema, PreserveCode, UseErrorWords, KeepReadOnlyNotice

\* Finite taxonomy of refusal causes reachable from Studio actions
FiniteCodes == {
  "input/invalid",
  "project/read_only_view",
  "element/locked",
  "element/missing",
  "key/life_range",
  "key/missing",
  "key/collision",
  "key/written",
  "timeline/before_zero",
  "timeline/overlap",
  "history/nothing_to_undo"
}

\* Kinds of Studio actions that can be attempted
Actions == {
  "ok_edit",
  "bad_schema",
  "read_only",
  "refuse_locked",
  "refuse_key_life",
  "refuse_key_missing",
  "refuse_timeline_bounds",
  "refuse_undo_empty"
}

VARIABLES
  doc,          \* document version counter (0..2)
  lastGoodDoc,  \* document version before the current in-flight operation
  phase,        \* "idle" | "hooked" (opFailed ran, caller catch pending) | "done"
  lastCode,     \* "none" | code \in FiniteCodes | "uncoded"
  lastReadOnly, \* TRUE when current failure is a read-only refusal
  shown         \* "none" | "localized" | "localized_action" | "raw_english"

vars == <<doc, lastGoodDoc, phase, lastCode, lastReadOnly, shown>>

CodeFor(a) ==
  CASE a = "bad_schema"             -> IF CodeSchema THEN "input/invalid" ELSE "uncoded"
    [] a = "read_only"              -> "project/read_only_view"
    [] a = "refuse_locked"          -> IF PreserveCode THEN "element/locked" ELSE "uncoded"
    [] a = "refuse_key_life"        -> IF PreserveCode THEN "key/life_range" ELSE "uncoded"
    [] a = "refuse_key_missing"     -> IF PreserveCode THEN "key/missing" ELSE "uncoded"
    [] a = "refuse_timeline_bounds" -> IF PreserveCode THEN "timeline/before_zero" ELSE "uncoded"
    [] a = "refuse_undo_empty"      -> "history/nothing_to_undo"
    [] OTHER                        -> "none"

RenderCaller(c) ==
  IF UseErrorWords /\ c \in FiniteCodes THEN "localized" ELSE "raw_english"

Init ==
  /\ doc = 0
  /\ lastGoodDoc = 0
  /\ phase = "idle"
  /\ lastCode = "none"
  /\ lastReadOnly = FALSE
  /\ shown = "none"

\* An allowed Studio edit succeeds and commits a new document version
Succeed ==
  /\ phase \in {"idle", "done"}
  /\ doc < 2
  /\ doc' = doc + 1
  /\ lastGoodDoc' = doc + 1
  /\ phase' = "done"
  /\ lastCode' = "none"
  /\ lastReadOnly' = FALSE
  /\ shown' = "none"

\* A disallowed Studio edit fails: document is untouched, opFailed hook runs first
Fail(a) ==
  /\ phase \in {"idle", "done"}
  /\ a \in Actions \ {"ok_edit"}
  /\ LET c == CodeFor(a)
         ro == (a = "read_only")
     IN /\ doc' = doc
        /\ lastGoodDoc' = doc
        /\ phase' = "hooked"
        /\ lastCode' = c
        /\ lastReadOnly' = ro
        /\ shown' = IF ro THEN "localized_action" ELSE "none"

\* Immediately after observeOp rethrows, the Studio caller's .catch runs tell(errorWords(e))
CallerCatch ==
  /\ phase = "hooked"
  /\ phase' = "done"
  /\ shown' =
       IF lastReadOnly /\ KeepReadOnlyNotice THEN shown
       ELSE RenderCaller(lastCode)
  /\ UNCHANGED <<doc, lastGoodDoc, lastCode, lastReadOnly>>

\* Toast auto-dismisses after timeout
Dismiss ==
  /\ phase = "done"
  /\ shown # "none"
  /\ shown' = "none"
  /\ phase' = "idle"
  /\ lastCode' = "none"
  /\ lastReadOnly' = FALSE
  /\ UNCHANGED <<doc, lastGoodDoc>>

Next ==
  \/ Succeed
  \/ \E a \in Actions \ {"ok_edit"} : Fail(a)
  \/ CallerCatch
  \/ Dismiss

Spec == Init /\ [][Next]_vars

\* ---- Invariants ----
\* 1. Every displayed notification is localized (never raw English).
AlwaysLocalized == shown # "raw_english"

\* 2. Every refused operation carries a code from the closed finite set.
NoUncodedRefusal == lastCode \in (FiniteCodes \cup {"none"})

\* 3. Once a read-only refusal has shown its action toast, caller catch never drops it.
NoReadOnlyOverwrite == (phase = "done" /\ lastReadOnly) => shown = "localized_action"

\* 4. A refused operation never mutates the document.
AtomicOnRefusal == (lastCode # "none") => doc = lastGoodDoc
=============================================================================
