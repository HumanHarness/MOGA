----------------------------- MODULE SiteFrames -----------------------------
\* What browser storage gives up first (web/src/site-frames.ts, opfs-baked.ts, budget.ts). Every project of the site
\* keeps frames in one storage beside documents and media. A write that storage refuses lets frames go and is made
\* once more; past the site's budget frames go, then media the cloud has. One unit of storage each. So:
\*
\*   NoLoss      a document is refused only when no frame is left in storage, whichever project it is of
\*   FramesFirst media goes only when no frame that is not in use is left
\*   InUse       a frame in use goes only for a document, and only when none is left that is not in use
\*   OldestFirst a frame goes only when no project opened before its own has one to give
\*
\* SiteWide = FALSE: a refused write looks at its own project's frames only, as before #2422, and NoLoss fails.
\* Media = "first": the budget lets media go before frames, as before #2422, and FramesFirst fails.
EXTENDS Naturals, FiniteSets, Sequences

CONSTANTS Projects, Room, Budget, MaxDocs, SiteWide, Media

VARIABLES
  order,    \* the projects, the one opened longest ago first
  idle,     \* each project's frames not in use
  using,    \* each project's frames in use
  docs,     \* documents stored
  media,    \* media files stored that the cloud has too
  bad       \* rules broken by a step

vars == <<order, idle, using, docs, media, bad>>

RECURSIVE Sum(_, _)
Sum(f, S) == IF S = {} THEN 0 ELSE LET p == CHOOSE x \in S : TRUE IN f[p] + Sum(f, S \ {p})
Idle == Sum(idle, Projects)
Using == Sum(using, Projects)
Used == Idle + Using + docs + media

At(p) == CHOOSE i \in 1..Len(order) : order[i] = p
\* the project to give a frame of kind f, looking at the projects in S
Giver(f, S) == CHOOSE p \in S : f[p] > 0 /\ \A q \in S : f[q] > 0 => At(p) <= At(q)
Has(f, S) == \E p \in S : f[p] > 0
Look(p) == IF SiteWide THEN Projects ELSE {p}

Orders == {s \in [1..Cardinality(Projects) -> Projects] : \A p \in Projects : \E i \in DOMAIN s : s[i] = p}

Init == /\ order \in Orders
        /\ idle = [p \in Projects |-> 0] /\ using = [p \in Projects |-> 0]
        /\ docs = 0 /\ media = 0 /\ bad = {}

Late(p, f) == IF \E q \in Projects : f[q] > 0 /\ At(q) < At(p) THEN {"OldestFirst"} ELSE {}

Open(p) == /\ order' = Append(SelectSeq(order, LAMBDA q : q # p), p)
           /\ UNCHANGED <<idle, using, docs, media, bad>>

Play(p) == idle[p] > 0 /\ idle' = [idle EXCEPT ![p] = @ - 1] /\ using' = [using EXCEPT ![p] = @ + 1] /\ UNCHANGED <<order, docs, media, bad>>
Stop(p) == using[p] > 0 /\ idle' = [idle EXCEPT ![p] = @ + 1] /\ using' = [using EXCEPT ![p] = @ - 1] /\ UNCHANGED <<order, docs, media, bad>>

\* a frame just baked is in use; with no room and none to give it is dropped
Bake(p) ==
  \/ Used < Room /\ using' = [using EXCEPT ![p] = @ + 1] /\ UNCHANGED <<order, idle, docs, media, bad>>
  \/ /\ Used = Room /\ Has(idle, Look(p))
     /\ LET g == Giver(idle, Look(p)) IN idle' = [idle EXCEPT ![g] = @ - 1] /\ bad' = bad \cup (IF SiteWide THEN Late(g, idle) ELSE {})
     /\ using' = [using EXCEPT ![p] = @ + 1]
     /\ UNCHANGED <<order, docs, media>>

Save(p) == docs < MaxDocs /\
  \/ Used < Room /\ docs' = docs + 1 /\ UNCHANGED <<order, idle, using, media, bad>>
  \/ /\ Used = Room /\ Has(idle, Look(p))
     /\ LET g == Giver(idle, Look(p)) IN idle' = [idle EXCEPT ![g] = @ - 1] /\ bad' = bad \cup (IF SiteWide THEN Late(g, idle) ELSE {})
     /\ docs' = docs + 1 /\ UNCHANGED <<order, using, media>>
  \/ /\ Used = Room /\ ~Has(idle, Look(p)) /\ Has(using, Look(p))
     /\ LET g == Giver(using, Look(p)) IN using' = [using EXCEPT ![g] = @ - 1] /\ bad' = bad \cup (IF Idle > 0 /\ SiteWide THEN {"InUse"} ELSE {})
     /\ docs' = docs + 1 /\ UNCHANGED <<order, idle, media>>
  \/ /\ Used = Room /\ ~Has(idle, Look(p)) /\ ~Has(using, Look(p))
     /\ bad' = bad \cup (IF Idle + Using > 0 THEN {"NoLoss"} ELSE {})
     /\ UNCHANGED <<order, idle, using, docs, media>>

Fetch == Used < Room /\ media' = media + 1 /\ UNCHANGED <<order, idle, using, docs, bad>>

\* the budget's check, one thing at a time
Trim == Used > Budget /\
  \/ /\ Idle > 0 /\ (Media = "last" \/ media = 0)
     /\ LET g == Giver(idle, Projects) IN idle' = [idle EXCEPT ![g] = @ - 1] /\ bad' = bad \cup Late(g, idle)
     /\ UNCHANGED <<order, using, docs, media>>
  \/ /\ media > 0 /\ (Media = "first" \/ Idle = 0)
     /\ media' = media - 1 /\ bad' = bad \cup (IF Idle > 0 THEN {"FramesFirst"} ELSE {})
     /\ UNCHANGED <<order, idle, using, docs>>

Next == Trim \/ Fetch \/ \E p \in Projects : Open(p) \/ Play(p) \/ Stop(p) \/ Bake(p) \/ Save(p)

Spec == Init /\ [][Next]_vars

Fits == Used <= Room
NoLoss == "NoLoss" \notin bad
FramesFirst == "FramesFirst" \notin bad
InUse == "InUse" \notin bad
OldestFirst == "OldestFirst" \notin bad
=============================================================================
