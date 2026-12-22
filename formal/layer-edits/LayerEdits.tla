---------------------------- MODULE LayerEdits ----------------------------
\* studio/features/timeline-paste.ts, ops/registry/tsx-paste.ts, ops/registry/timeline-paste.ts
\* and core/tsx-time.ts. A layer carries a sequence of values, one per frame.
\* The stack runs bottom to top. History keeps one undo and redo. The clipboard
\* survives both. Check all walks of up to four presses, including playhead moves.
EXTENDS Integers, Sequences
CONSTANTS Snapshot, Rebase
VARIABLES stack, prev, next, at, clip, steps, safe
vars == <<stack, prev, next, at, clip, steps, safe>>

Layer(id, start, values) == [id |-> id, start |-> start, values |-> values]
Init == /\ stack = <<Layer(1,0,<<0,1,4>>), Layer(2,1,<<7,8>>)>>
        /\ prev = <<>> /\ next = <<>> /\ clip = <<>>
        /\ at = 1 /\ steps = 0 /\ safe = TRUE

Edit(s) == /\ stack' = s /\ prev' = <<stack>> /\ next' = <<>> /\ UNCHANGED at
Drop(i) == SubSeq(stack,1,i-1) \o SubSeq(stack,i+1,Len(stack))
Fresh == 3 + steps
Split(i) ==
  LET a == stack[i]
      k == at - a.start
      n == Len(a.values)
      first == Layer(a.id,a.start,SubSeq(a.values,1,k))
      second == Layer(Fresh,at,SubSeq(a.values,IF Rebase THEN k+1 ELSE 1,n))
  IN /\ k > 0 /\ k < n
     /\ Edit(SubSeq(stack,1,i-1) \o <<first,second>> \o SubSeq(stack,i+1,Len(stack)))
     /\ UNCHANGED clip
     /\ safe' = (stack'[i].id = a.id /\ stack'[i+1].id = Fresh
             /\ stack'[i].start + Len(stack'[i].values) = stack'[i+1].start
             /\ stack'[i].values \o stack'[i+1].values = a.values)

Press ==
  \/ \E t \in 0..3 : /\ at' = t /\ UNCHANGED <<stack,prev,next,clip,safe>>
  \/ \E i \in DOMAIN stack :
       \/ Split(i)
       \/ /\ Edit(Drop(i)) /\ UNCHANGED <<clip,safe>>
       \/ /\ clip' = <<stack[i]>> /\ UNCHANGED <<stack,prev,next,at,safe>>
       \/ /\ Edit(Drop(i)) /\ clip' = <<stack[i]>> /\ UNCHANGED safe
  \/ /\ Len(clip) = 1
     /\ LET available == Snapshot \/ (\E i \in DOMAIN stack : stack[i] = clip[1])
        IN /\ Edit(IF available THEN Append(stack,Layer(Fresh,at,clip[1].values)) ELSE stack)
           /\ safe' = (Len(stack') = Len(stack)+1 /\ stack'[Len(stack')].values = clip[1].values)
     /\ UNCHANGED clip
  \/ /\ Len(prev) = 1 /\ stack' = prev[1] /\ next' = <<stack>> /\ prev' = <<>>
     /\ UNCHANGED <<at,clip,safe>>
  \/ /\ Len(next) = 1 /\ stack' = next[1] /\ prev' = <<stack>> /\ next' = <<>>
     /\ UNCHANGED <<at,clip,safe>>

Next == /\ steps < 4 /\ steps' = steps + 1 /\ Press
Spec == Init /\ [][Next]_vars
MotionAndOrder == safe
Valid == \A i \in DOMAIN stack : /\ Len(stack[i].values) > 0
                                /\ \A j \in 1..(i-1) : stack[i].id # stack[j].id
=============================================================================
