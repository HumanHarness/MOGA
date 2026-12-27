----------------------- MODULE PictureEffects -----------------------
EXTENDS Naturals, Sequences, FiniteSets, TLC

\* The effects of a video's or an image's picture: core/node-edits.ts addEffect, chainAfter and dropEffects, beside a
\* video's sound effects (core/tsx-edits.ts add, ops/registry/sound-effects.ts putEffects).
\* The requested sequences are independent of the children and wires each edit writes.
CONSTANTS TakeOutput, SoundLast, MaxHistory
VARIABLES doc, wanted, heard, history
vars == <<doc, wanted, heard, history>>
Fx == {1, 2, 3}
Snd == {11, 12}
\* the layer itself, and the Output, which no wire names
Self == 0
Out == 99
\* children in the order written; what each effect takes; what the Output shows
Bare == [children |-> <<>>, wires |-> [i \in {} |-> Self], shows |-> Self]
Init == doc = Bare /\ wanted = <<>> /\ heard = <<>> /\ history = <<>>
Has(x) == \E k \in 1..Len(doc.children) : doc.children[k] = x
At(x) == CHOOSE k \in 1..Len(doc.children) : doc.children[k] = x
Insert(s, k, x) == SubSeq(s, 1, k) \o <<x>> \o SubSeq(s, k + 1, Len(s))
Without(s, x) == SelectSeq(s, LAMBDA y : y # x)
Place(s, x) == CHOOSE k \in 1..Len(s) : s[k] = x
IsSnd(x) == x \in Snd
Save == Len(history) < MaxHistory /\ history' = Append(history, <<doc, wanted, heard>>)

\* the document with effect i after the picture `from`, whose taker takes i instead
Put(d, i, from) ==
    LET after(v) == IF v = from THEN i ELSE v
        kids == IF \E k \in 1..Len(d.children) : d.children[k] = Out THEN d.children ELSE Append(d.children, Out)
        at == IF from # Self THEN CHOOSE k \in 1..Len(kids) : kids[k] = from
              ELSE (CHOOSE k \in 1..Len(kids) : ~IsSnd(kids[k]) /\ \A j \in 1..(k-1) : IsSnd(kids[j])) - 1
    IN [children |-> Insert(kids, at, i),
        wires |-> [k \in DOMAIN d.wires |-> after(d.wires[k])] @@ (i :> from),
        shows |-> after(d.shows)]
\* the document without effect i: what took it takes what it took; the last one gone takes the Output with it
Drop(d, i) ==
    LET bypass(v) == IF v = i THEN d.wires[i] ELSE v
        kids == Without(d.children, i)
        left == DOMAIN d.wires \ {i}
    IN [children |-> IF left = {} /\ TakeOutput THEN Without(kids, Out) ELSE kids,
        wires |-> [k \in left |-> bypass(d.wires[k])],
        shows |-> bypass(d.shows)]

Add(i) == /\ i \notin DOMAIN doc.wires /\ Save /\ UNCHANGED heard
          /\ doc' = Put(doc, i, doc.shows) /\ wanted' = Append(wanted, i)
Move(i, from) ==
    /\ i \in DOMAIN doc.wires /\ from # i /\ from \in {Self} \cup DOMAIN doc.wires /\ doc.wires[i] # from
    /\ Save /\ UNCHANGED heard
    /\ LET d == Drop(doc, i)
           rest == Without(wanted, i)
       IN /\ doc' = Put(d, i, from)
          /\ wanted' = Insert(rest, IF from = Self THEN 0 ELSE Place(rest, from), i)
Remove(i) == /\ i \in DOMAIN doc.wires /\ Save /\ UNCHANGED heard
             /\ doc' = Drop(doc, i) /\ wanted' = Without(wanted, i)
Hear(s) ==
    /\ ~Has(s) /\ Save /\ UNCHANGED wanted /\ heard' = Append(heard, s)
    /\ LET end == IF SoundLast THEN Len(doc.children) ELSE Cardinality({k \in 1..Len(doc.children) : IsSnd(doc.children[k])})
       IN doc' = [doc EXCEPT !.children = Insert(@, end, s)]
Quiet(s) == /\ Has(s) /\ Save /\ UNCHANGED wanted /\ heard' = Without(heard, s)
            /\ doc' = [doc EXCEPT !.children = Without(@, s)]
Undo == /\ history # <<>>
        /\ LET last == history[Len(history)] IN doc' = last[1] /\ wanted' = last[2] /\ heard' = last[3]
        /\ history' = SubSeq(history, 1, Len(history) - 1)
Next == \/ Undo
        \/ \E i \in Fx : Add(i) \/ Remove(i) \/ \E f \in {Self} \cup Fx : Move(i, f)
        \/ \E s \in Snd : Hear(s) \/ Quiet(s)
Spec == Init /\ [][Next]_vars

\* The file reads as it runs: the sound's effects, the picture's in their order, then the Output that shows the last.
Written == doc.children = heard \o wanted \o (IF wanted = <<>> THEN <<>> ELSE <<Out>>)
Chain == /\ DOMAIN doc.wires = {wanted[k] : k \in 1..Len(wanted)}
         /\ doc.shows = (IF wanted = <<>> THEN Self ELSE wanted[Len(wanted)])
         /\ \A k \in 1..Len(wanted) : doc.wires[wanted[k]] = IF k = 1 THEN Self ELSE wanted[k-1]
\* The last effect gone, the element is as it was first written.
BareAgain == wanted = <<>> /\ heard = <<>> => doc = Bare
====================================================================
