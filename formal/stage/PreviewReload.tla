-------------------------- MODULE PreviewReload --------------------------
EXTENDS Naturals, FiniteSets
CONSTANTS ReloadOnLayout, ReloadOnTab, AcceptStale, ReplayTier
VARIABLES selected, expanded, size, tier, appliedTier, issuedTier, target, version, generation, pending,
          drawn, event, sentNow, published

vars == <<selected, expanded, size, tier, appliedTier, issuedTier, target, version, generation,
          pending, drawn, event, sentNow, published>>
UI == {"select", "disclose", "resize", "bakeTier", "playhead", "hover", "inlineTab", "pin"}
Content == {"target", "document", "theme", "language", "motion", "resolution", "hello", "retry"}

\* Start with a drawn frame. Three further generations allow A -> B -> A
\* with both old replies outstanding. A generation denotes the whole load key.
Init == /\ selected = FALSE /\ expanded = FALSE /\ size = 0 /\ tier = 0
        /\ appliedTier = 0 /\ issuedTier = 0
        /\ target = 0 /\ version = 0 /\ generation = 0 /\ pending = {}
        /\ drawn = 0 /\ event = "init" /\ sentNow = FALSE /\ published = FALSE

Issue(issue) == /\ sentNow' = issue
                /\ generation' = IF issue THEN generation + 1 ELSE generation
                /\ generation' <= 3
                /\ issuedTier' = IF issue THEN tier' ELSE issuedTier
                /\ pending' = IF issue THEN pending \cup {generation'} ELSE pending
                /\ UNCHANGED drawn /\ published' = FALSE

\* A changed inspector or toolbar may relayout the preview even in the same tier.
\* The former load effect read shownShare's raw layout signal via bakeScale().
View(e) == /\ e \in UI /\ event' = e
           /\ selected' = IF e = "select" THEN ~selected ELSE selected
           /\ expanded' = IF e = "disclose" THEN ~expanded ELSE expanded
           /\ size' \in IF e \in {"resize","select","disclose"} THEN {0,1} ELSE {size}
           /\ tier' \in IF e = "bakeTier" \/ size' # size THEN {0,1} ELSE {tier}
           /\ appliedTier' = tier'
           /\ Issue((ReloadOnLayout /\ (size' # size \/ tier' # tier)) \/ (ReloadOnTab /\ e \in {"inlineTab","pin"}))
           /\ UNCHANGED <<target,version>>

Change(e) == /\ e \in Content /\ event' = e
             /\ target' = IF e = "target" THEN 1-target ELSE target
             /\ version' = IF e = "document" THEN 1-version ELSE version
             /\ UNCHANGED <<selected,expanded,size,tier,appliedTier>>
             /\ Issue(TRUE)

Reply(n) == /\ n \in pending /\ event' = "reply" /\ sentNow' = FALSE
            /\ published' = (n = generation \/ AcceptStale)
            /\ appliedTier' = IF ReplayTier /\ n = generation THEN issuedTier ELSE appliedTier
            /\ drawn' = IF published' THEN n ELSE drawn
            /\ pending' = pending \ {n}
            /\ UNCHANGED <<selected,expanded,size,tier,issuedTier,target,version,generation>>

Next == (\E e \in UI: View(e)) \/ (\E e \in Content: Change(e)) \/ (\E n \in pending: Reply(n))
Spec == Init /\ [][Next]_vars
OnlyContentReloads == sentNow => event \in Content
ContentIsLoaded == event \in Content => sentNow
LatestTierWins == appliedTier = tier
CurrentReplyOnly == published => drawn = generation
=============================================================================
