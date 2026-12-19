--------------------------- MODULE Roster ---------------------------
(* #2052. One person's organizations as the Hub keeps them (hub/workos.ts refresh, hub/space-orgs.ts, hub/orgs.ts
   removeMember and setRole). WorkOS keeps each membership (ws: its id, 0 none) and lists them a page at a time:
   o1 on the first page, o2 on the second. An organization's space keeps its roster (row: the membership it knows and
   the person's role). The person's own space keeps a record of every organization and role (cache), which rooms and
   the Hub's checks read. Two reads of WorkOS may be under way at once (a sign-in's, an event's); each takes a number
   before its first page, lists a page, puts what it found on each organization's roster, and finally writes the record.
   WorkOS may end or make a membership at any moment (its dashboard, an accepted invitation), and may be down. The Hub
   removes a member and changes a role itself.

   Policy names what the code does, or one thing it did before (#2052) or might do instead:
   - "code": every page is read; a read is kept only when no read that began later was kept, and it leaves alone each
     organization the Hub changed after it began (stamp); a read that fails keeps nothing; the Hub's own change of a
     role or a removal writes the person's record at once; a roster remembers the memberships the Hub ended, and a
     membership new to the roster starts as a member; removing ends every membership WorkOS has for the person there.
   - "first": only the first page is read.            - "last": the read that ends last is kept.
   - "seq": the Hub's own change refuses any read that began before it, whole.
   - "partial": a read that fails keeps the pages it read.
   - "roleRead": a role changed by the Hub reaches the record only by the next read of WorkOS.
   - "resurrect": a read puts back on the roster a membership the Hub ended after the read listed it.
   - "oldId": removing ends only the membership the roster remembers.
   - "keepRole": a membership new to the roster keeps the role the roster had.

   Consistent: the record differs from the truth about an organization only when the truth changed after the newest
   read that ended began (WorkOS's event for it is still owed: its read is under way or WorkOS is down), and never
   after the Hub's own change. RosterHonest: no membership the Hub ended is on a roster. *)
EXTENDS Naturals

CONSTANTS Policy, MaxTime
Orgs == {"o1", "o2"}
Page(o) == IF o = "o1" THEN 1 ELSE 2
Reads == {1, 2}
Roles == {"none", "member", "admin"}

VARIABLES ws, row, gone, cache, stamp, floor, now, up, rd, last, known, grant
vars == <<ws, row, gone, cache, stamp, floor, now, up, rd, last, known, grant>>

Idle == [st |-> "idle", t |-> 0, pg |-> 1, got |-> [o \in Orgs |-> 0], role |-> [o \in Orgs |-> "none"]]

(* what the person is: no membership at WorkOS, none; the role the Hub last gave this membership (grant, which only
   the model keeps); else a member, as every invitation makes them *)
Truth(o) == IF ws[o] = 0 THEN "none" ELSE IF grant[o].id = ws[o] THEN grant[o].role ELSE "member"

Init == /\ ws = [o \in Orgs |-> 0]
        /\ row = [o \in Orgs |-> [id |-> 0, role |-> "none"]]
        /\ gone = [o \in Orgs |-> {}]
        /\ cache = [o \in Orgs |-> "none"]
        /\ stamp = [o \in Orgs |-> 0]
        /\ floor = 0
        /\ now = 0
        /\ up = TRUE
        /\ rd = [i \in Reads |-> Idle]
        /\ last = [o \in Orgs |-> 0]
        /\ known = [o \in Orgs |-> 0]
        /\ grant = [o \in Orgs |-> [id |-> 0, role |-> "none"]]

Tick == now < MaxTime /\ now' = now + 1

(* WorkOS makes a membership (an invitation accepted) or ends one (its dashboard): the Hub hears by an event later *)
Invite(o) == /\ ws[o] = 0 /\ Tick
             /\ ws' = [ws EXCEPT ![o] = now + 1]
             /\ last' = [last EXCEPT ![o] = now + 1]
             /\ UNCHANGED <<row, gone, cache, stamp, floor, up, rd, known, grant>>
Drop(o) == /\ ws[o] # 0 /\ Tick
           /\ ws' = [ws EXCEPT ![o] = 0]
           /\ last' = [last EXCEPT ![o] = now + 1]
           /\ UNCHANGED <<row, gone, cache, stamp, floor, up, rd, known, grant>>

(* the Hub's own change: known at once *)
Direct(o, role) == /\ stamp' = IF Policy = "seq" THEN stamp ELSE [stamp EXCEPT ![o] = now + 1]
                   /\ floor' = IF Policy = "seq" THEN now + 1 ELSE floor
                   /\ last' = [last EXCEPT ![o] = now + 1]
                   /\ known' = [known EXCEPT ![o] = now + 1]

Remove(o) == /\ up /\ row[o].role # "none" /\ Tick
             /\ LET ended == IF Policy = "oldId" THEN {row[o].id} ELSE {row[o].id, ws[o]} \ {0}
                IN /\ ws' = IF ws[o] \in ended THEN [ws EXCEPT ![o] = 0] ELSE ws
                   /\ gone' = [gone EXCEPT ![o] = gone[o] \cup ended]
             /\ row' = [row EXCEPT ![o] = [id |-> 0, role |-> "none"]]
             /\ cache' = [cache EXCEPT ![o] = "none"]
             /\ Direct(o, "none")
             /\ UNCHANGED <<up, rd, grant>>

SetRole(o, r) == /\ up /\ row[o].role \notin {"none", r} /\ ws[o] = row[o].id /\ Tick
                 /\ row' = [row EXCEPT ![o].role = r]
                 /\ cache' = IF Policy = "roleRead" THEN cache ELSE [cache EXCEPT ![o] = r]
                 /\ grant' = [grant EXCEPT ![o] = [id |-> ws[o], role |-> r]]
                 /\ Direct(o, r)
                 /\ UNCHANGED <<ws, gone, up, rd>>

Outage == /\ up' = ~up
          /\ UNCHANGED <<ws, row, gone, cache, stamp, floor, now, rd, last, known, grant>>

Begin(i) == /\ rd[i].st = "idle" /\ Tick
            /\ rd' = [rd EXCEPT ![i] = [Idle EXCEPT !.st = "list", !.t = now + 1]]
            /\ UNCHANGED <<ws, row, gone, cache, stamp, floor, up, last, known, grant>>

List(i) == /\ rd[i].st = "list" /\ up
           /\ rd' = [rd EXCEPT ![i].st = "join",
                               ![i].got = [o \in Orgs |-> IF Page(o) = rd[i].pg THEN ws[o] ELSE rd[i].got[o]]]
           /\ UNCHANGED <<ws, row, gone, cache, stamp, floor, now, up, last, known, grant>>

(* each membership listed on this page goes on its organization's roster, and its role is read there *)
Joined(o, id) == IF id \in gone[o] /\ Policy # "resurrect" THEN row[o]
                 ELSE IF row[o].role = "none" THEN [id |-> id, role |-> "member"]
                 ELSE IF row[o].id = id \/ Policy = "keepRole" THEN [id |-> id, role |-> row[o].role]
                 ELSE [id |-> id, role |-> "member"]
Join(i) == /\ rd[i].st = "join"
           /\ LET on == {o \in Orgs : Page(o) = rd[i].pg /\ rd[i].got[o] # 0}
                  next == [o \in Orgs |-> IF o \in on THEN Joined(o, rd[i].got[o]) ELSE row[o]]
                  lastPage == rd[i].pg = 2 \/ Policy = "first"
              IN /\ row' = next
                 /\ rd' = [rd EXCEPT ![i].role = [o \in Orgs |-> IF o \in on /\ next[o].id = rd[i].got[o] THEN next[o].role ELSE rd[i].role[o]],
                                     ![i].st = IF lastPage THEN "write" ELSE "list",
                                     ![i].pg = IF lastPage THEN rd[i].pg ELSE rd[i].pg + 1]
           /\ UNCHANGED <<ws, gone, cache, stamp, floor, now, up, last, known, grant>>

Keep(i) ==
  LET t == rd[i].t
      take(o) == Policy \in {"last", "seq"} \/ stamp[o] <= t
      kept == Policy = "last" \/ t >= floor
  IN /\ cache' = IF kept THEN [o \in Orgs |-> IF take(o) THEN rd[i].role[o] ELSE cache[o]] ELSE cache
     /\ floor' = IF kept THEN t ELSE floor
     /\ stamp' = IF kept THEN [o \in Orgs |-> IF stamp[o] <= t THEN 0 ELSE stamp[o]] ELSE stamp

Write(i) == /\ rd[i].st = "write"
            /\ Keep(i)
            /\ known' = [o \in Orgs |-> IF known[o] < rd[i].t THEN rd[i].t ELSE known[o]]
            /\ rd' = [rd EXCEPT ![i] = Idle]
            /\ UNCHANGED <<ws, row, gone, now, up, last, grant>>

(* WorkOS down mid-read: the read ends; "partial" keeps the pages it read *)
Fail(i) == /\ rd[i].st = "list" /\ ~up
           /\ IF Policy = "partial" /\ rd[i].pg = 2 THEN Keep(i) ELSE UNCHANGED <<cache, floor, stamp>>
           /\ rd' = [rd EXCEPT ![i] = Idle]
           /\ UNCHANGED <<ws, row, gone, now, up, last, known, grant>>

Next == \/ Outage
        \/ \E o \in Orgs : Invite(o) \/ Drop(o) \/ Remove(o) \/ \E r \in {"member", "admin"} : SetRole(o, r)
        \/ \E i \in Reads : Begin(i) \/ List(i) \/ Join(i) \/ Write(i) \/ Fail(i)

Spec == Init /\ [][Next]_vars

Consistent == \A o \in Orgs : cache[o] # Truth(o) => last[o] > known[o]
RosterHonest == \A o \in Orgs : row[o].role # "none" => row[o].id \notin gone[o]
=====================================================================
