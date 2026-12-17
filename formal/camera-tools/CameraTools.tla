---------------------------- MODULE CameraTools ----------------------------
(* agent/modes.ts, agent/toolset.ts, mcp/server.ts. Enumerate every pair of
   operations, including a write followed by a denial. A single call is
   represented by a read followed by that call. Runtime errors stop the
   suffix but retain earlier commits. *)
EXTENDS Naturals, Sequences
CONSTANTS Preflight, FilterDiscovery
Modes == {"compose","edit","design","external"}
Ops == {"rig","move","otherEdit","restricted","malformed","nested","runtime"}
Visible(m) == {"rig","move"} \cup IF m \in {"design","external"} THEN {"otherEdit"} ELSE {}
Admitted(m,op) == op \in Visible(m) \/ op = "runtime"
VARIABLES mode, request, pc, writes, shown
vars == <<mode,request,pc,writes,shown>>
Valid == \A i \in 1..2 : Admitted(mode,request[i])
Init == /\ mode \in Modes
        /\ request \in [1..2 -> Ops]
        /\ pc = 0 /\ writes = <<>> /\ shown = {}
Discover == /\ pc = 0
            /\ shown' = IF FilterDiscovery THEN Visible(mode) ELSE {"rig","move","otherEdit"}
            /\ pc' = IF Preflight /\ ~Valid THEN 3 ELSE 1
            /\ UNCHANGED <<mode,request,writes>>
Execute == /\ pc \in 1..2
           /\ LET op == request[pc] IN
              IF ~Admitted(mode,op) \/ op = "runtime"
              THEN /\ pc' = 3 /\ UNCHANGED writes
              ELSE /\ pc' = pc + 1
                   /\ writes' = IF op = "rig" THEN writes ELSE Append(writes,pc)
           /\ UNCHANGED <<mode,request,shown>>
Spec == Init /\ [][Discover \/ Execute]_vars
Scoped == shown \subseteq Visible(mode)
NoPartial == ~Valid => writes = <<>>
OnlyAllowed == \A k \in 1..Len(writes) : request[writes[k]] \in Visible(mode)
Ordered == pc = 3 /\ Valid =>
    writes = SelectSeq(<<1,2>>, LAMBDA j: request[j] \in {"move","otherEdit"} /\ (j = 1 \/ request[1] # "runtime"))
============================================================================
