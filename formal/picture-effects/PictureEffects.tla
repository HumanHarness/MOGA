----------------------- MODULE PictureEffects -----------------------
EXTENDS Naturals, Sequences, FiniteSets, TLC

\* The effects of a video's or an image's picture on two copies of a live-synced project that are edited at once:
\* core/node-edits.ts addEffect, chainAfter and dropEffects, merged by core/sync-patch.ts. A change goes to the room, which
\* takes one at a time and sends it to both copies in that order; a copy shows the room's project with its own changes
\* still on their way made on top. An added element whose id is taken goes in under a free one: here each is its own.
\*
\* Wired = FALSE is what is written: an element holds its effects and nothing else, run in the order they stand.
\* Wired = TRUE is the form refused in review: each effect names what it takes (`in`), and an Output what is shown.
CONSTANTS Fx, Wired, MaxEdits
VARIABLES room, base, queue, edits, got, gone
vars == <<room, base, queue, edits, got, gone>>
Copies == {1, 2}
Self == 0
Out(c) == 90 + c
Outs == {91, 92}
None == 99

\* kids: the ids in the order written; in: what each effect or Output takes (every id, so an attribute merges by itself);
\* name: the layer's own id, which each copy may change
Bare == [kids |-> <<>>, in |-> [i \in Fx \cup Outs |-> None], name |-> 0]
Has(d, x) == \E k \in 1..Len(d.kids) : d.kids[k] = x
Place(s, x) == CHOOSE k \in 1..Len(s) : s[k] = x
Without(s, x) == SelectSeq(s, LAMBDA y : y # x)
Insert(s, k, x) == SubSeq(s, 1, k) \o <<x>> \o SubSeq(s, k + 1, Len(s))
Kids(d) == {d.kids[k] : k \in 1..Len(d.kids)}
Effects(d) == Kids(d) \cap Fx
\* x placed after `after` (Self: first; one no longer there: last)
PlaceAfter(s, x, after) == Insert(s, IF after = Self THEN 0 ELSE IF \E k \in 1..Len(s) : s[k] = after THEN Place(s, after) ELSE Len(s), x)

\* One change as it is sent: elements removed, elements put after another, what each names, the layer's name. Each is
\* made by itself on whatever the room has by then; one for an element no longer there is dropped.
Made(d, ch) ==
    LET left == SelectSeq(d.kids, LAMBDA y : y \notin ch.del)
        RECURSIVE puts(_, _)
        puts(s, k) == IF k > Len(ch.put) THEN s
                      ELSE LET p == ch.put[k]
                               there == \E j \in 1..Len(s) : s[j] = p.id
                           IN puts(IF p.new \/ there THEN PlaceAfter(Without(s, p.id), p.id, p.after) ELSE s, k + 1)
        kids == puts(left, 1)
        here == {kids[k] : k \in 1..Len(kids)}
    IN [kids |-> kids,
        in |-> [i \in DOMAIN d.in |-> IF i \notin here THEN None ELSE IF i \in DOMAIN ch.in THEN ch.in[i] ELSE d.in[i]],
        name |-> IF ch.name = 0 THEN d.name ELSE ch.name]
RECURSIVE MadeAll(_, _)
MadeAll(d, s) == IF s = <<>> THEN d ELSE MadeAll(Made(d, Head(s)), Tail(s))
Shown(c) == MadeAll(base[c], queue[c])

NoIn == [i \in {} |-> Self]
Change(del, put, in, name) == [del |-> del, put |-> put, in |-> in, name |-> name]
OutputOf(d) == IF Kids(d) \cap Outs = {} THEN None ELSE CHOOSE o \in Kids(d) \cap Outs : TRUE
\* what is shown last, on a copy whose layer has at least one effect
LastOf(d) == LET o == OutputOf(d) IN IF o = None THEN Self ELSE d.in[o]
Send(c, ch) == /\ edits < MaxEdits /\ edits' = edits + 1
               /\ queue' = [queue EXCEPT ![c] = Append(@, ch)] /\ UNCHANGED <<room, base>>

Add(c, i) ==
    LET d == Shown(c)
        o == OutputOf(d)
    IN /\ i \notin got /\ got' = got \cup {i} /\ UNCHANGED gone
       /\ IF ~Wired
          THEN Send(c, Change({}, <<[id |-> i, after |-> IF d.kids = <<>> THEN Self ELSE d.kids[Len(d.kids)], new |-> TRUE]>>, NoIn, 0))
          ELSE IF o = None
          THEN Out(c) \notin got /\ Send(c, Change({}, <<[id |-> i, after |-> Self, new |-> TRUE], [id |-> Out(c), after |-> i, new |-> TRUE]>>,
                                                   (i :> Self) @@ (Out(c) :> i), 0))
          ELSE Send(c, Change({}, <<[id |-> i, after |-> LastOf(d), new |-> TRUE]>>, (i :> LastOf(d)) @@ (o :> i), 0))
Remove(c, i) ==
    LET d == Shown(c)
        takers == {x \in Kids(d) : d.in[x] = i}
    IN /\ i \in Effects(d) /\ gone' = gone \cup {i} /\ UNCHANGED got
       /\ IF ~Wired THEN Send(c, Change({i}, <<>>, NoIn, 0))
          ELSE IF Effects(d) = {i} THEN Send(c, Change({i} \cup (Kids(d) \cap Outs), <<>>, NoIn, 0))
          ELSE Send(c, Change({i}, <<>>, [x \in takers |-> d.in[i]], 0))
\* moving is the order alone; the wired form's is its removal and an add at once, and is not needed to show it breaks
Move(c, i, after) ==
    LET d == Shown(c) IN
    /\ ~Wired /\ i \in Effects(d) /\ after \in (Effects(d) \cup {Self}) \ {i} /\ UNCHANGED <<got, gone>>
    /\ PlaceAfter(Without(d.kids, i), i, after) # d.kids
    /\ Send(c, Change({}, <<[id |-> i, after |-> after, new |-> FALSE]>>, NoIn, 0))
Rename(c) == /\ Shown(c).name # c /\ Send(c, Change({}, <<>>, NoIn, c)) /\ UNCHANGED <<got, gone>>
\* the room takes the oldest change of a copy, and both have it
Take(c) == /\ queue[c] # <<>>
           /\ room' = Made(room, Head(queue[c])) /\ base' = [x \in Copies |-> room']
           /\ queue' = [queue EXCEPT ![c] = Tail(@)] /\ UNCHANGED <<edits, got, gone>>
Init == room = Bare /\ base = [c \in Copies |-> Bare] /\ queue = [c \in Copies |-> <<>>] /\ edits = 0 /\ got = {} /\ gone = {}
Next == \E c \in Copies : Take(c) \/ Rename(c) \/ \E i \in Fx : Add(c, i) \/ Remove(c, i) \/ \E a \in Fx \cup {Self} : Move(c, i, a)
Spec == Init /\ [][Next]_vars

\* The layer draws on every copy at every moment: with an effect in it, one thing says what is shown, and every name in
\* it is of something it holds. With no wires written, there is nothing to name.
Draws(d) == Wired /\ Kids(d) # {} =>
    /\ Cardinality(Kids(d) \cap Outs) = 1
    /\ \A x \in Kids(d) : d.in[x] = Self \/ d.in[x] \in Effects(d)
Drawable == Draws(room) /\ \A c \in Copies : Draws(Shown(c))
\* Every change taken, both copies have the room's project, and it holds each effect added and not removed, once.
Settled == \A c \in Copies : queue[c] = <<>>
Same == Settled => \A c \in Copies : Shown(c) = room
Kept == Settled => Effects(room) = got \ gone
Once == \A c \in Copies : Len(Shown(c).kids) = Cardinality(Kids(Shown(c)))
\* The last effect gone, the element is as it was first written.
BareAgain == ~Wired /\ Settled /\ got = gone => room.kids = <<>>
====================================================================
