---------------------------- MODULE Presence ----------------------------
(* Who is on a project on this computer (ops/presence.ts). Each participant is a process (a Studio window, an agent
   through moga mcp) that may say a state, call (editing, then looking once it answers), beat, or stop for good (crash or
   close). The server holds the table and decides the timeouts: idle (looking -> here), silent (-> away) and gone
   (away -> absent). A live process beats more often than the silent timeout (BEAT_MS < SILENT_MS), so the server can
   only find it silent once it has stopped: Beats = TRUE. Taking that out (Beats = FALSE) shows a live one marked away.
   An agent may run calls side by side (Claude Code's parallel tool calls): Parallel = TRUE. The code counts the changes
   in flight (ops/presence-agent.ts), so a read that starts or a change that answers while another change still runs
   says editing: Counts = TRUE. Without the count (Counts = FALSE) a participant mid-change is shown looking. *)
EXTENDS Naturals

CONSTANTS Ps, Beats, AnswerEnds, Parallel, Counts

(* changes in flight for one participant, at most *)
MaxCalls == 2

States == {"absent", "here", "looking", "editing", "away"}
(* PRESENCE in ops/presence.ts; leaving (absent) is allowed from any state *)
Table == [here |-> {"here", "looking", "editing", "away"},
          looking |-> {"looking", "here", "editing", "away"},
          editing |-> {"editing", "looking", "away"},
          away |-> {"away", "here", "looking", "editing"},
          absent |-> {"here", "looking", "editing"}]

VARIABLES st, alive, calls, moved

vars == <<st, alive, calls, moved>>

TypeOK == st \in [Ps -> States] /\ alive \in [Ps -> BOOLEAN] /\ calls \in [Ps -> 0..MaxCalls] /\ moved \in BOOLEAN

Init == st = [p \in Ps |-> "absent"] /\ alive = [p \in Ps |-> TRUE] /\ calls = [p \in Ps |-> 0] /\ moved = TRUE

Go(p, s) == /\ st' = [st EXCEPT ![p] = s]
            /\ moved' = (s = "absent" \/ s \in Table[st[p]])

(* a window opens, an agent connects *)
Join(p) == alive[p] /\ st[p] = "absent" /\ Go(p, "here") /\ UNCHANGED <<alive, calls>>
(* may another call start now: always one at a time, or beside the ones running *)
Free(p) == Parallel \/ calls[p] = 0
(* a pick, a look, a read call: looking, or editing still while a change of its runs (Counts) *)
Look(p) == alive[p] /\ st[p] # "absent" /\ Free(p) /\ Go(p, IF Counts /\ calls[p] > 0 THEN "editing" ELSE "looking") /\ UNCHANGED <<alive, calls>>
(* a change starts: editing until it answers *)
Call(p) == alive[p] /\ st[p] # "absent" /\ Free(p) /\ calls[p] < MaxCalls /\ Go(p, "editing") /\ calls' = [calls EXCEPT ![p] = @ + 1] /\ UNCHANGED alive
(* it answered: looking, or editing still while another change runs (callStarts' end). Without AnswerEnds the end is
   never said *)
Answer(p) == alive[p] /\ calls[p] > 0 /\ calls' = [calls EXCEPT ![p] = @ - 1] /\ UNCHANGED alive
             /\ IF AnswerEnds THEN Go(p, IF Counts /\ calls[p] > 1 THEN "editing" ELSE "looking") ELSE UNCHANGED <<st, moved>>
(* a heartbeat after being away: here *)
Beat(p) == alive[p] /\ st[p] = "away" /\ Go(p, "here") /\ UNCHANGED <<alive, calls>>
(* the process ends without a word (killed), or says it is leaving *)
Crash(p) == alive[p] /\ alive' = [alive EXCEPT ![p] = FALSE] /\ calls' = [calls EXCEPT ![p] = 0] /\ UNCHANGED <<st, moved>>
Leave(p) == alive[p] /\ calls[p] = 0 /\ st[p] # "absent" /\ Go(p, "absent") /\ UNCHANGED <<alive, calls>>
(* the server's timeouts *)
Idle(p) == st[p] = "looking" /\ calls[p] = 0 /\ Go(p, "here") /\ UNCHANGED <<alive, calls>>
Silent(p) == st[p] \notin {"absent", "away"} /\ (~alive[p] \/ ~Beats) /\ Go(p, "away") /\ UNCHANGED <<alive, calls>>
Gone(p) == st[p] = "away" /\ (~alive[p] \/ ~Beats) /\ Go(p, "absent") /\ UNCHANGED <<alive, calls>>

Next == \E p \in Ps : Join(p) \/ Look(p) \/ Call(p) \/ Answer(p) \/ Beat(p) \/ Crash(p) \/ Leave(p) \/ Idle(p) \/ Silent(p) \/ Gone(p)

Spec == Init /\ [][Next]_vars /\ \A p \in Ps : WF_vars(Answer(p)) /\ WF_vars(Silent(p)) /\ WF_vars(Gone(p))

(* every move is one the table allows *)
TableOnly == moved
(* a live participant that joined is never shown away or dropped: only a stopped one goes quiet *)
LiveShown == \A p \in Ps : alive[p] /\ st[p] # "absent" => st[p] # "away"
(* a live participant with a change in flight is shown editing *)
EditShown == \A p \in Ps : alive[p] /\ calls[p] > 0 => st[p] = "editing"
(* editing is never left standing: once no change of its is in flight (each answered, or the process stopped), it
   stops showing editing. An agent that keeps starting changes beside running ones edits for as long as it does *)
EditingEnds == \A p \in Ps : (st[p] = "editing" /\ calls[p] = 0) ~> (st[p] # "editing")
(* a process that stopped is cleared from the table *)
Cleared == \A p \in Ps : (~alive[p]) ~> (st[p] = "absent")
=============================================================================
