---------------------------- MODULE Presence ----------------------------
(* Who is on a project on this computer (ops/presence.ts). Each participant is a process (a Studio window, an agent
   through moga mcp) that may say a state, call (editing, then looking once it answers), beat, or stop for good (crash or
   close). The server holds the table and decides the timeouts: idle (looking -> here), silent (-> away) and gone
   (away -> absent). A live process beats more often than the silent timeout (BEAT_MS < SILENT_MS), so the server can
   only find it silent once it has stopped: Beats = TRUE. Taking that out (Beats = FALSE) shows a live one marked away. *)
EXTENDS Naturals

CONSTANTS Ps, Beats, AnswerEnds

States == {"absent", "here", "looking", "editing", "away"}
(* PRESENCE in ops/presence.ts; leaving (absent) is allowed from any state *)
Table == [here |-> {"here", "looking", "editing", "away"},
          looking |-> {"looking", "here", "editing", "away"},
          editing |-> {"editing", "looking", "away"},
          away |-> {"away", "here", "looking", "editing"},
          absent |-> {"here", "looking", "editing"}]

VARIABLES st, alive, calling, moved

vars == <<st, alive, calling, moved>>

TypeOK == st \in [Ps -> States] /\ alive \in [Ps -> BOOLEAN] /\ calling \in [Ps -> BOOLEAN] /\ moved \in BOOLEAN

Init == st = [p \in Ps |-> "absent"] /\ alive = [p \in Ps |-> TRUE] /\ calling = [p \in Ps |-> FALSE] /\ moved = TRUE

Go(p, s) == /\ st' = [st EXCEPT ![p] = s]
            /\ moved' = (s = "absent" \/ s \in Table[st[p]])

(* a window opens, an agent connects *)
Join(p) == alive[p] /\ st[p] = "absent" /\ Go(p, "here") /\ UNCHANGED <<alive, calling>>
(* a pick, a look: looking *)
Look(p) == alive[p] /\ st[p] # "absent" /\ ~calling[p] /\ Go(p, "looking") /\ UNCHANGED <<alive, calling>>
(* a change starts: editing until it answers *)
Call(p) == alive[p] /\ st[p] # "absent" /\ ~calling[p] /\ Go(p, "editing") /\ calling' = [calling EXCEPT ![p] = TRUE] /\ UNCHANGED alive
(* it answered: looking (callStarts' end). Without AnswerEnds the end is never said *)
Answer(p) == alive[p] /\ calling[p] /\ calling' = [calling EXCEPT ![p] = FALSE] /\ UNCHANGED alive
             /\ IF AnswerEnds THEN Go(p, "looking") ELSE UNCHANGED <<st, moved>>
(* a heartbeat after being away: here *)
Beat(p) == alive[p] /\ st[p] = "away" /\ Go(p, "here") /\ UNCHANGED <<alive, calling>>
(* the process ends without a word (killed), or says it is leaving *)
Crash(p) == alive[p] /\ alive' = [alive EXCEPT ![p] = FALSE] /\ calling' = [calling EXCEPT ![p] = FALSE] /\ UNCHANGED <<st, moved>>
Leave(p) == alive[p] /\ ~calling[p] /\ st[p] # "absent" /\ Go(p, "absent") /\ UNCHANGED <<alive, calling>>
(* the server's timeouts *)
Idle(p) == st[p] = "looking" /\ ~calling[p] /\ Go(p, "here") /\ UNCHANGED <<alive, calling>>
Silent(p) == st[p] \notin {"absent", "away"} /\ (~alive[p] \/ ~Beats) /\ Go(p, "away") /\ UNCHANGED <<alive, calling>>
Gone(p) == st[p] = "away" /\ (~alive[p] \/ ~Beats) /\ Go(p, "absent") /\ UNCHANGED <<alive, calling>>

Next == \E p \in Ps : Join(p) \/ Look(p) \/ Call(p) \/ Answer(p) \/ Beat(p) \/ Crash(p) \/ Leave(p) \/ Idle(p) \/ Silent(p) \/ Gone(p)

Spec == Init /\ [][Next]_vars /\ \A p \in Ps : WF_vars(Answer(p)) /\ WF_vars(Silent(p)) /\ WF_vars(Gone(p))

(* every move is one the table allows *)
TableOnly == moved
(* a live participant that joined is never shown away or dropped: only a stopped one goes quiet *)
LiveShown == \A p \in Ps : alive[p] /\ st[p] # "absent" => st[p] # "away"
(* editing is never left standing: a call that answers says so, and a stopped process is found silent *)
EditingEnds == \A p \in Ps : (st[p] = "editing") ~> (st[p] # "editing")
(* a process that stopped is cleared from the table *)
Cleared == \A p \in Ps : (~alive[p]) ~> (st[p] = "absent")
=============================================================================
