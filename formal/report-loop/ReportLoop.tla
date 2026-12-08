---------------------------- MODULE ReportLoop ----------------------------
EXTENDS Naturals
CONSTANTS Guard, OptedIn, RetainLocalFailure
VARIABLES waiting, sent, failures, localFailures
vars == <<waiting, sent, failures, localFailures>>

(* One independent Studio error. Track can fail even when the person has opted
   in. Two sends are sufficient to expose a self-report, and weak fairness is
   conditional on a pending report being able to return or fail. *)
Init ==
    /\ waiting = OptedIn
    /\ sent = 0 /\ failures = 0 /\ localFailures = 0

(* studio/log.ts retains the track operation's failure locally; it does not
   invoke the error-reporting sink (studio/features/consent.tsx) on it. *)
ReportFails ==
    /\ waiting /\ sent < 2
    /\ sent' = sent + 1
    /\ failures' = failures + 1
    /\ localFailures' = localFailures + IF RetainLocalFailure THEN 1 ELSE 0
    /\ waiting' = ~Guard

ReportSucceeds ==
    /\ waiting /\ sent < 2
    /\ sent' = sent + 1 /\ waiting' = FALSE
    /\ UNCHANGED <<failures, localFailures>>

Next == ReportFails \/ ReportSucceeds
Spec == Init /\ [][Next]_vars /\ WF_vars(Next)

NoSelfReporting == sent <= 1
EveryFailureIsRetained == localFailures = failures
NoUnconsentedReporting == OptedIn \/ sent = 0
StopsAfterThisError == <>~waiting
=============================================================================
