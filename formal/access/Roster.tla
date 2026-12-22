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
   - "code": every page is read; a read is kept only when no read that began later was kept; for an organization the
     Hub changed after it began (stamp: when, the role it left, the membership it was for) it keeps what the Hub said,
     unless it found no membership there (gone) or another one than the Hub's change was for (renewed: the roster
     starts it as a member); a read that fails keeps nothing; the Hub's own change of a role or a removal writes the
     person's record at once, a role only in an organization the record has; a roster remembers the memberships the
     Hub ended, and a membership new to the roster starts as a member; removing ends every membership WorkOS has for
     the person there. The Hub changes a role whatever WorkOS has meanwhile (ended, renewed): it knows its roster.
   - "first": only the first page is read.            - "last": the read that ends last is kept.
   - "seq": the Hub's own change refuses any read that began before it, whole.
   - "partial": a read that fails keeps the pages it read.
   - "roleRead": a role changed by the Hub reaches the record only by the next read of WorkOS.
   - "resurrect": a read puts back on the roster a membership the Hub ended after the read listed it.
   - "oldId": removing ends only the membership the roster remembers.
   - "keepRole": a membership new to the roster keeps the role the roster had.
   - "dropUnlisted": a read that did not list an organization the Hub changed after it began drops it.
   - "oldRead": a read that listed an older membership puts it on a roster that has a newer one.
   - "clearForgets": staff clearing a membership WorkOS refused to end drops it from the removed ones.
   - "settleRowOnly": inviting the person again takes back only the row to end, leaving the membership removed.
   - "roleBack": a role change writes the record whether or not it has the organization, and a read keeps whatever
     the record has for an organization the Hub changed after it began (#2052 before review).

   Consistent: the record differs from the truth about an organization only when the truth changed after the newest
   read that ended began (WorkOS's event for it is still owed: its read is under way or WorkOS is down), and never
   after the Hub's own change. RosterHonest: no membership the Hub ended (out: removed and not invited back) is on a
   roster. A removal WorkOS refuses to end leaves the membership at WorkOS (stuck) but out: the truth is "none". *)
EXTENDS Naturals

CONSTANTS Policy, MaxTime
Orgs == {"o1", "o2"}
Page(o) == IF o = "o1" THEN 1 ELSE 2
Reads == {1, 2}
Roles == {"none", "member", "admin"}

VARIABLES ws, row, gone, cache, stamp, floor, now, up, rd, last, known, grant, stuck, out
vars == <<ws, row, gone, cache, stamp, floor, now, up, rd, last, known, grant, stuck, out>>

NoStamp == [at |-> 0, role |-> "none", id |-> 0]
Idle == [st |-> "idle", t |-> 0, pg |-> 1, got |-> [o \in Orgs |-> 0], role |-> [o \in Orgs |-> "none"]]

(* what the person is: no membership at WorkOS, none; the role the Hub last gave this membership (grant, which only
   the model keeps: the Hub gives it to the membership its roster knows); else a member, as every invitation makes
   them *)
Truth(o) == IF ws[o] = 0 \/ ws[o] \in out[o] THEN "none" ELSE IF grant[o].id = ws[o] THEN grant[o].role ELSE "member"

Init == /\ ws = [o \in Orgs |-> 0]
        /\ row = [o \in Orgs |-> [id |-> 0, role |-> "none"]]
        /\ gone = [o \in Orgs |-> {}]
        /\ cache = [o \in Orgs |-> "none"]
        /\ stamp = [o \in Orgs |-> NoStamp]
        /\ floor = 0
        /\ now = 0
        /\ up = TRUE
        /\ rd = [i \in Reads |-> Idle]
        /\ last = [o \in Orgs |-> 0]
        /\ known = [o \in Orgs |-> 0]
        /\ grant = [o \in Orgs |-> [id |-> 0, role |-> "none"]]
        /\ stuck = [o \in Orgs |-> {}]
        /\ out = [o \in Orgs |-> {}]

Tick == now < MaxTime /\ now' = now + 1

(* WorkOS makes a membership (an invitation accepted) or ends one (its dashboard): the Hub hears by an event later *)
Invite(o) == /\ ws[o] = 0 /\ Tick
             /\ ws' = [ws EXCEPT ![o] = now + 1]
             /\ last' = [last EXCEPT ![o] = now + 1]
             /\ UNCHANGED <<row, gone, cache, stamp, floor, up, rd, known, grant, stuck, out>>
Drop(o) == /\ ws[o] # 0 /\ Tick
           /\ ws' = [ws EXCEPT ![o] = 0]
           /\ last' = [last EXCEPT ![o] = now + 1]
           /\ UNCHANGED <<row, gone, cache, stamp, floor, up, rd, known, grant, stuck, out>>

(* the Hub's own change, for the membership id *)
Direct(o, role, id) == /\ stamp' = IF Policy = "seq" THEN stamp ELSE [stamp EXCEPT ![o] = [at |-> now + 1, role |-> role, id |-> id]]
                       /\ floor' = IF Policy = "seq" THEN now + 1 ELSE floor
(* a change of the truth the Hub made itself: known at once *)
Learn(o) == /\ last' = [last EXCEPT ![o] = now + 1]
            /\ known' = [known EXCEPT ![o] = now + 1]

Remove(o, refused) ==
             /\ up /\ row[o].role # "none" /\ Tick
             /\ LET ended == IF Policy = "oldId" THEN {row[o].id} ELSE {row[o].id, ws[o]} \ {0}
                IN /\ ws' = IF ws[o] \in ended /\ ~refused THEN [ws EXCEPT ![o] = 0] ELSE ws
                   /\ stuck' = IF ws[o] \in ended /\ refused THEN [stuck EXCEPT ![o] = stuck[o] \cup {ws[o]}] ELSE stuck
                   /\ gone' = [gone EXCEPT ![o] = gone[o] \cup ended]
                   /\ out' = [out EXCEPT ![o] = out[o] \cup ended]
             /\ row' = [row EXCEPT ![o] = [id |-> 0, role |-> "none"]]
             /\ cache' = [cache EXCEPT ![o] = "none"]
             /\ Direct(o, "none", 0)
             /\ Learn(o)
             /\ UNCHANGED <<up, rd, grant>>

(* MOGA's staff and a membership WorkOS refused to end (hub/orgs.ts endingRoute): retry ends it once WorkOS lets it
   go; clear stops trying, keeping it removed (kept_out; "clearForgets": dropped from gone, as a trim would) *)
Retry(o) == /\ stuck[o] # {}
            /\ ws' = IF ws[o] \in stuck[o] THEN [ws EXCEPT ![o] = 0] ELSE ws
            /\ stuck' = [stuck EXCEPT ![o] = {}]
            /\ UNCHANGED <<row, gone, cache, stamp, floor, now, up, rd, last, known, grant, out>>
Clear(o) == /\ stuck[o] # {}
            /\ stuck' = [stuck EXCEPT ![o] = {}]
            /\ gone' = IF Policy = "clearForgets" THEN [gone EXCEPT ![o] = gone[o] \ stuck[o]] ELSE gone
            /\ UNCHANGED <<ws, row, cache, stamp, floor, now, up, rd, last, known, grant, out>>

(* an admin invites the person again while WorkOS still has a membership the Hub removed (refused, or cleared):
   it is taken back (settle), so the next read puts them on the roster as a member, with no new invitation; the
   person's record learns it by that read. "settleRowOnly": only its row to end goes, still removed in gone *)
Reinvite(o) == /\ up /\ row[o].role = "none" /\ ws[o] \in out[o] /\ Tick
               /\ stuck' = [stuck EXCEPT ![o] = stuck[o] \ {ws[o]}]
               /\ gone' = IF Policy = "settleRowOnly" THEN gone ELSE [gone EXCEPT ![o] = gone[o] \ {ws[o]}]
               /\ out' = [out EXCEPT ![o] = out[o] \ {ws[o]}]
               /\ grant' = [grant EXCEPT ![o] = [id |-> 0, role |-> "none"]]
               /\ last' = [last EXCEPT ![o] = now + 1]
               /\ UNCHANGED <<ws, row, cache, stamp, floor, up, rd, known>>

(* the role of the membership on the roster, whatever WorkOS has now: it changes the truth only when that membership
   is still WorkOS's (else the person is gone, or a renewed membership is a member). Known at once when it reaches the
   record; one the record does not have yet (the read that put them on the roster has not written it) is owed to that
   read, which keeps the Hub's role for the membership it found *)
SetRole(o, r) == /\ up /\ row[o].role \notin {"none", r} /\ Tick
                 /\ row' = [row EXCEPT ![o].role = r]
                 /\ cache' = CASE Policy = "roleRead" -> cache
                                [] Policy = "roleBack" \/ cache[o] # "none" -> [cache EXCEPT ![o] = r]
                                [] OTHER -> cache
                 /\ grant' = [grant EXCEPT ![o] = [id |-> row[o].id, role |-> r]]
                 /\ Direct(o, r, row[o].id)
                 /\ IF ws[o] = row[o].id /\ cache'[o] = r THEN Learn(o) ELSE UNCHANGED <<last, known, stuck, out>>
                 /\ UNCHANGED <<ws, gone, up, rd, stuck, out>>

Outage == /\ up' = ~up
          /\ UNCHANGED <<ws, row, gone, cache, stamp, floor, now, rd, last, known, grant, stuck, out>>

Begin(i) == /\ rd[i].st = "idle" /\ Tick
            /\ rd' = [rd EXCEPT ![i] = [Idle EXCEPT !.st = "list", !.t = now + 1]]
            /\ UNCHANGED <<ws, row, gone, cache, stamp, floor, up, last, known, grant, stuck, out>>

List(i) == /\ rd[i].st = "list" /\ up
           /\ rd' = [rd EXCEPT ![i].st = "join",
                               ![i].got = [o \in Orgs |-> IF Page(o) = rd[i].pg THEN ws[o] ELSE rd[i].got[o]]]
           /\ UNCHANGED <<ws, row, gone, cache, stamp, floor, now, up, last, known, grant, stuck, out>>

(* each membership listed on this page goes on its organization's roster, and its role is read there; a roster that
   has a newer membership (WorkOS's ids are ULIDs: a later one sorts after) is left as it is, whichever read listed it
   first: reads list in any order *)
Joined(o, id) == IF id \in gone[o] /\ Policy # "resurrect" THEN row[o]
                 ELSE IF id < row[o].id /\ Policy # "oldRead" THEN row[o]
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
           /\ UNCHANGED <<ws, gone, cache, stamp, floor, now, up, last, known, grant, stuck, out>>

(* what read i found in o: a membership, with a role on the roster for it *)
Found(i, o) == rd[i].got[o] # 0 /\ rd[i].role[o] # "none"
(* the Hub changed o after read i began, and the read did not find it there: gone at WorkOS, or not there yet when
   its page was listed while an older read listed it later. The read keeps the Hub's and leaves the record to be read
   again before it is trusted (known stays) *)
Doubt(i, o) == Policy \notin {"roleBack", "dropUnlisted"} /\ stamp[o].at > rd[i].t /\ stamp[o].role # "none" /\ ~Found(i, o) /\ cache[o] # "none"

Keep(i) ==
  LET t == rd[i].t
      take(o) == Policy \in {"last", "seq"} \/ stamp[o].at <= t
      (* the Hub changed it after the read began *)
      after(o) == CASE Policy = "dropUnlisted" /\ ~Found(i, o) -> "none"
                    [] Policy = "roleBack" \/ ~Found(i, o) -> cache[o]
                    [] stamp[o].role = "none" -> "none"
                    [] stamp[o].id >= rd[i].got[o] -> stamp[o].role
                    [] OTHER -> rd[i].role[o]
      kept == Policy = "last" \/ t >= floor
  IN /\ cache' = IF kept THEN [o \in Orgs |-> IF take(o) THEN rd[i].role[o] ELSE after(o)] ELSE cache
     /\ floor' = IF kept THEN t ELSE floor
     /\ stamp' = IF kept THEN [o \in Orgs |-> IF stamp[o].at <= t THEN NoStamp ELSE stamp[o]] ELSE stamp

Write(i) == /\ rd[i].st = "write"
            /\ Keep(i)
            /\ known' = IF \E o \in Orgs : Doubt(i, o) THEN known
                        ELSE [o \in Orgs |-> IF known[o] < rd[i].t THEN rd[i].t ELSE known[o]]
            /\ rd' = [rd EXCEPT ![i] = Idle]
            /\ UNCHANGED <<ws, row, gone, now, up, last, grant, stuck, out>>

(* WorkOS down mid-read: the read ends; "partial" keeps the pages it read *)
Fail(i) == /\ rd[i].st = "list" /\ ~up
           /\ IF Policy = "partial" /\ rd[i].pg = 2 THEN Keep(i) ELSE UNCHANGED <<cache, floor, stamp, stuck, out>>
           /\ rd' = [rd EXCEPT ![i] = Idle]
           /\ UNCHANGED <<ws, row, gone, now, up, last, known, grant, stuck, out>>

Next == \/ Outage
        \/ \E o \in Orgs : Invite(o) \/ Drop(o) \/ Remove(o, FALSE) \/ Remove(o, TRUE) \/ Retry(o) \/ Clear(o) \/ Reinvite(o) \/ \E r \in {"member", "admin"} : SetRole(o, r)
        \/ \E i \in Reads : Begin(i) \/ List(i) \/ Join(i) \/ Write(i) \/ Fail(i)

Spec == Init /\ [][Next]_vars

Consistent == \A o \in Orgs : cache[o] # Truth(o) => last[o] > known[o]
RosterHonest == \A o \in Orgs : row[o].role # "none" => row[o].id \notin out[o]
=====================================================================
