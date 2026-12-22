----------------------------- MODULE PlayReports -----------------------------
EXTENDS Naturals
CONSTANT Fault
VARIABLES play, active, mounted, sent, kind, head, rollback, falseEnd
vars == <<play, active, mounted, sent, kind, head, rollback, falseEnd>>

\* One loaded composition. A seek can restart past a queued report. Hold a time at
\* frame 3 or the end in the worker, web view port or native event queue.
Init == /\ play = 1 /\ active = TRUE /\ mounted = TRUE
        /\ rollback = FALSE /\ falseEnd = FALSE
        /\ sent = 0 /\ kind = "none" /\ head = 1

\* engine-serve.emit, host.reply or Stage::now/render before frame.emit.
Emit == /\ mounted /\ active /\ kind = "none"
        /\ kind' \in (IF head < 3 THEN {"time", "ended"} ELSE {"ended"}) /\ sent' = play
        /\ UNCHANGED <<play, active, mounted, head, rollback, falseEnd>>

\* preview-stage playAt after pause/seek or directly on a loop boundary.
Play == /\ mounted /\ play < 3
        /\ play' = play + 1 /\ active' = TRUE /\ head' \in {5, 1, head}
        /\ UNCHANGED <<mounted, sent, kind, rollback, falseEnd>>
PauseOrSeek == /\ mounted /\ active /\ active' = FALSE
               /\ head' \in {head, 1}
               /\ UNCHANGED <<play, mounted, sent, kind, rollback, falseEnd>>
Release == /\ mounted /\ mounted' = FALSE
           /\ UNCHANGED <<play, active, sent, kind, head, rollback, falseEnd>>

\* The receiver checks before changing running/playing or sampled time.
Accept == mounted /\ active /\ (sent = play \/ Fault = kind)
Deliver == /\ kind # "none"
           /\ active' = IF Accept /\ kind = "ended" THEN FALSE ELSE active
           /\ head' = IF Accept /\ kind = "time" THEN 3 ELSE head
           /\ rollback' = ((sent # play \/ ~mounted \/ ~active) /\ head' # head)
           /\ falseEnd' = ((sent # play \/ ~mounted \/ ~active) /\ active' # active)
           /\ kind' = "none" /\ sent' = 0
           /\ UNCHANGED <<play, mounted>>
Next == Emit \/ Play \/ PauseOrSeek \/ Release \/ Deliver
Spec == Init /\ [][Next]_vars
NoRollback == ~rollback
NoFalseEnd == ~falseEnd
=============================================================================
