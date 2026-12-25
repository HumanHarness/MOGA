---------------------------- MODULE PageDomains ----------------------------
(***************************************************************************)
(* The domains a project lets its Html pages read from, on this device:    *)
(* core/page-domains.ts, ops/page-domains.ts, runtime/page-files.ts,       *)
(* engine/src/outside/domains.rs. The list is in the project, so others    *)
(* change it (sync, a folder copied here, opening a project from before    *)
(* there was a list, which names what its pages write out). The Studio     *)
(* shows what it holds that this device never showed, and the person says  *)
(* they have read what is on screen, which may be older than the project   *)
(* by then.                                                                *)
(***************************************************************************)
EXTENDS FiniteSets

CONSTANTS
  Domains,
  Marks,   \* "shown": what was on screen is marked as seen; "now": what the project says when the answer comes
  Reads,   \* "list": a page is held to the list; "any": to nothing
  Opens    \* "again": a page read under another list is read again; "keeps": it goes on with the one it had

VARIABLES
  list,    \* the project's domains
  seen,    \* those this device has marked as seen
  told,    \* those the person was shown, or chose here
  note,    \* what is on screen
  under,   \* the list the open page was read under
  read     \* the domains the open page has read from

vars == <<list, seen, told, note, under, read>>

Init ==
  /\ list = {} /\ seen = {} /\ told = {} /\ note = {}
  /\ under = {} /\ read = {}

\* the page is read again when its list is another (the list is in its folder's hash)
Page(new) ==
  IF Opens = "again" /\ new # list THEN under' = new /\ read' = {} ELSE UNCHANGED <<under, read>>

Others ==
  \E new \in SUBSET Domains :
    /\ list' = new /\ Page(new)
    /\ UNCHANGED <<seen, told, note>>

Add ==
  \E d \in Domains :
    /\ list' = list \cup {d} /\ Page(list \cup {d})
    /\ seen' = (seen \cup {d}) \cap (list \cup {d})
    /\ told' = told \cup {d}
    /\ UNCHANGED note

Remove ==
  \E d \in list :
    /\ list' = list \ {d} /\ Page(list \ {d})
    /\ seen' = seen \cap (list \ {d})
    /\ UNCHANGED <<told, note>>

\* the note is drawn from the project as it is
Show ==
  /\ note' = list
  /\ UNCHANGED <<list, seen, told, under, read>>

GotIt ==
  /\ told' = told \cup note
  /\ seen' = IF Marks = "shown" THEN (seen \cup note) \cap list ELSE list
  /\ UNCHANGED <<list, note, under, read>>

\* the page is opened, or opened again
Open ==
  /\ under' = list /\ read' = {}
  /\ UNCHANGED <<list, seen, told, note>>

Load ==
  \E d \in Domains :
    /\ Reads = "any" \/ d \in under
    /\ read' = read \cup {d}
    /\ UNCHANGED <<list, seen, told, note, under>>

Next == Others \/ Add \/ Remove \/ Show \/ GotIt \/ Open \/ Load
Spec == Init /\ [][Next]_vars

\* the page on screen has read from no domain the project does not name
Held == read \subseteq list
\* a domain is taken as seen only when the person was shown it, or chose it here
Told == seen \subseteq told
=============================================================================
