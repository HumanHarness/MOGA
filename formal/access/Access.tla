---------------------------- MODULE Access ----------------------------
(* Who may edit a live-synced project (hub/room.ts, hub/plans.ts): each device has at most one socket to the room. A
   socket joins as an editor while fewer devices than the plan's limit edit (deviceRoom), else as a reader. How the
   room tells devices apart (Mode):
   - "said": by the id the hello says. A changed client may say another device's id or none (Spoof); a hello that says
     none (Anon) counts as a device of its own (NullFix = TRUE), or as one device with every other such hello.
   - "session": by the sign-in's session (hub/who.ts). A cheat copies another device's sign-in (Copy).
   - "full", the code: by the session, the fingerprint the hello says (ops/device.ts) and the network the socket came
     from (Cloudflare's address: hub/room.ts seat). A cheat may copy a sign-in (Copy) and say its fingerprint (Spoof);
     the network it cannot, unless the cheat's machines share one (Proxy). A hello with a sign-in and fingerprint
     already editing from another network takes over: those copies only view.
   The plan changes (paid, upgraded, downgraded, unpaid: 0); the room reads it on each socket's next message, and a
   downgrade makes the editors that joined last readers (pastLimit). A reader edits once there is room (Room.promote on a
   close, or on its next message). A socket may go silent (a crashed tab) and is closed once another socket's message
   finds it so (editing()). A reader's messages: the room lets through only hello, its beat and presence (Allow = TRUE)
   or drops only change and ask (Allow = FALSE). (Its uploads go to the account's chunks over HTTP, not to the room: a
   chunk is in the project only once a change names it, which the room drops.) Recheck = FALSE: a room that reads the plan only at hello; Promotes = FALSE: a reader that is
   never made an editor while it stays on (no promote, and its own messages never look again). *)
EXTENDS Naturals, FiniteSets

CONSTANTS Ds, Mode, Spoof, Copy, Proxy, Anon, NullFix, Allow, Recheck, Promotes, MaxLimit, MaxChanges, MaxTick

Kinds == {"change", "ask", "stop", "done", "turn"}
Blocked == IF Allow THEN Kinds ELSE {"change", "ask"}

VARIABLES conn, silent, claim, at, tick, limit, changes, writers, effect

vars == <<conn, silent, claim, at, tick, limit, changes, writers, effect>>

TypeOK == /\ conn \in [Ds -> {"off", "editor", "reader"}]
          /\ silent \in [Ds -> BOOLEAN]
          /\ claim \in [Ds -> [dev : Ds \cup {"none"}, sess : Ds, fp : Ds]]
          /\ at \in [Ds -> Nat]
          /\ limit \in 0..MaxLimit
          /\ writers \subseteq Ds
          /\ effect \in BOOLEAN

Init == /\ conn = [d \in Ds |-> "off"]
        /\ silent = [d \in Ds |-> FALSE]
        /\ claim = [d \in Ds |-> [dev |-> d, sess |-> d, fp |-> d]]
        /\ at = [d \in Ds |-> 0]
        /\ tick = 1
        /\ limit \in 0..MaxLimit
        /\ changes = 0
        /\ writers = {}
        /\ effect = FALSE

Editors == {e \in Ds : conn[e] = "editor"}
(* the network a device's sockets come from *)
Net(d) == IF Proxy THEN "proxy" ELSE d
(* the device the room takes a socket for *)
KeyOf(d, c) == CASE Mode = "said" -> IF c.dev = "none" THEN (IF NullFix THEN <<"anon", d, d>> ELSE <<"none", "none", "none">>)
                                     ELSE <<"dev", c.dev, c.dev>>
                 [] Mode = "session" -> <<"sess", c.sess, c.sess>>
                 [] OTHER -> <<c.sess, c.fp, Net(d)>>
Key(d) == KeyOf(d, claim[d])
(* what a device's hello may say: an id, a sign-in (its own, or a copied one), a fingerprint *)
Claims(d) == [dev : (IF Spoof THEN Ds ELSE {d}) \cup (IF Anon \/ Spoof THEN {"none"} ELSE {}),
              sess : IF Copy THEN Ds ELSE {d},
              fp : IF Spoof THEN Ds ELSE {d}]
(* the copies a hello takes over: the same sign-in and fingerprint, editing from another network *)
Taken(d, c) == IF Mode = "full" THEN {e \in Editors : e # d /\ claim[e].sess = c.sess /\ claim[e].fp = c.fp /\ Net(e) # Net(d)} ELSE {}

(* deviceRoom: the devices editing now, this one's left out, under the limit *)
RoomFor(d, k) == Cardinality({Key(e) : e \in Editors \ {d}} \ {k}) < limit
(* pastLimit: the devices editing that joined after the first `limit` *)
First(k) == CHOOSE t \in {at[e] : e \in {x \in Editors : Key(x) = k}} : \A e \in Editors : Key(e) = k => t <= at[e]
Past(d) == Cardinality({First(Key(e)) : e \in {x \in Editors : First(Key(x)) < First(Key(d))}}) >= limit

(* a silent socket is closed when another's message looks at who edits (editing()) *)
Sweep(e) == /\ silent[e] /\ conn[e] # "off"
            /\ \E o \in Ds : o # e /\ conn[o] # "off" /\ ~silent[o]
            /\ conn' = [conn EXCEPT ![e] = "off"] /\ silent' = [silent EXCEPT ![e] = FALSE]
            /\ writers' = writers \ {e}
            /\ UNCHANGED <<claim, at, tick, limit, changes, effect>>

Join(d) == /\ conn[d] = "off" /\ tick < MaxTick
           /\ \E c \in Claims(d) :
                LET gone == Taken(d, c)
                    left == [e \in Ds |-> IF e \in gone THEN "reader" ELSE conn[e]]
                    room == Cardinality({Key(e) : e \in {x \in Ds : left[x] = "editor"} \ {d}} \ {KeyOf(d, c)}) < limit
                IN /\ claim' = [claim EXCEPT ![d] = c]
                   /\ conn' = [left EXCEPT ![d] = IF room THEN "editor" ELSE "reader"]
                   /\ writers' = writers \ gone
           /\ at' = [at EXCEPT ![d] = tick] /\ tick' = tick + 1
           /\ UNCHANGED <<silent, limit, changes, effect>>

Leave(d) == /\ conn[d] # "off" /\ ~silent[d]
            /\ conn' = [conn EXCEPT ![d] = "off"]
            /\ writers' = writers \ {d}
            /\ UNCHANGED <<silent, claim, at, tick, limit, changes, effect>>

Crash(d) == /\ conn[d] # "off" /\ ~silent[d]
            /\ silent' = [silent EXCEPT ![d] = TRUE]
            /\ UNCHANGED <<conn, claim, at, tick, limit, changes, writers, effect>>

(* a reader edits once there is room (a close, or its own next message after the plan grew) *)
Promote(d) == /\ conn[d] = "reader" /\ ~silent[d] /\ RoomFor(d, Key(d))
              /\ conn' = [conn EXCEPT ![d] = "editor"]
              /\ UNCHANGED <<silent, claim, at, tick, limit, changes, writers, effect>>

(* an editor's message: the plan read again first; past the limit it is a reader now and its change is dropped *)
Write(d) == /\ conn[d] = "editor" /\ ~silent[d]
            /\ IF Recheck /\ Past(d)
                 THEN conn' = [conn EXCEPT ![d] = "reader"] /\ writers' = writers \ {d}
                 ELSE writers' = writers \cup {d} /\ UNCHANGED conn
            /\ UNCHANGED <<silent, claim, at, tick, limit, changes, effect>>

(* a reader sends something anyway (a changed client, or one that had not heard it reads yet) *)
ReaderSends(d) == /\ conn[d] = "reader" /\ ~silent[d]
                  /\ \E k \in Kinds : effect' = (effect \/ k \notin Blocked)
                  /\ UNCHANGED <<conn, silent, claim, at, tick, limit, changes, writers>>

(* paid, upgraded, downgraded, unpaid: the devices that write from now on count against the new limit *)
Plan == /\ changes < MaxChanges
        /\ \E l \in 0..MaxLimit : l # limit /\ limit' = l
        /\ changes' = changes + 1 /\ writers' = {}
        /\ UNCHANGED <<conn, silent, claim, at, tick, effect>>

Next == \/ Plan
        \/ \E d \in Ds : Join(d) \/ Leave(d) \/ Crash(d) \/ Sweep(d) \/ Promote(d) \/ Write(d) \/ ReaderSends(d)

(* a socket's copy beats (presence, every 15 s while anyone is on it): its next message comes *)
Fair == \A d \in Ds : (Promotes => WF_vars(Promote(d))) /\ WF_vars(Sweep(d)) /\ WF_vars(Write(d))
Spec == Init /\ [][Next]_vars /\ Fair

(* never more devices write at once than the plan allows: those that wrote since the plan last changed and still hold
   their socket as editors *)
WithinPlan == Cardinality(writers) <= limit
(* nothing a reader sends changes anything *)
ReaderNoEffect == ~effect
(* a device the plan has room for ends up editing: while it stays on and the devices on the project fit the plan, it is
   an editor from some point on *)
Fits(d) == conn[d] # "off" /\ ~silent[d] /\ Cardinality({e \in Ds : conn[e] # "off"}) <= limit
PaidEdits == \A d \in Ds : <>[]Fits(d) => <>[](conn[d] = "editor")
=============================================================================
