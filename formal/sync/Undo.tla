---------------------------- MODULE Undo ----------------------------
\* ops/history.ts replay, next, inverse and take. Interleave the copies' commits in
\* every order, after delivery. One copy's people and agents share its stacks.
\* Room.tla checks delivery separately. These are independent leaf properties of
\* a readable document, without parent replacements, reordering or file errors.
EXTENDS Naturals, Sequences

CONSTANTS Copies, Props, Values, MaxSteps, Policy
VARIABLES doc, history, done, undone, remaining, roundTrip
vars == <<doc, history, done, undone, remaining, roundTrip>>

Init ==
  /\ doc = [p \in Props |-> 0]
  /\ history = <<>>
  /\ done = [c \in Copies |-> <<>>]
  /\ undone = done
  /\ remaining = <<>>
  /\ roundTrip = FALSE

Changed(a, b) == {p \in Props : a[p] # b[p]}
Step == Len(history) + 1

\* Stacks contain indices of the latest commits for their steps. The opposite
\* stack gets the actual inverse commit, including only what it changed.
Commit(c, result, partialUndo) ==
  LET changed == Changed(doc, result) IN
    /\ doc' = result
    /\ history' = Append(history, [who |-> c, before |-> doc, after |-> result,
                                   partialUndo |-> partialUndo])
    \* Independent oracle: a peer writing a property immediately retires it
    \* from every older step of the other copies, even if the value comes back.
    /\ remaining' = Append([i \in DOMAIN history |->
         IF history[i].who = c THEN remaining[i] ELSE remaining[i] \ changed], changed)

Edit(c) ==
  /\ \E result \in [Props -> Values] : result # doc /\ Commit(c, result, FALSE)
  /\ done' = [done EXCEPT ![c] = Append(@, Step)]
  /\ undone' = [undone EXCEPT ![c] = <<>>]
  /\ UNCHANGED roundTrip

\* Invert patches whose current values match and whose paths no remote
\* commit touched since. Comparing values alone misses changes back and forth.
Inverse(i) ==
  LET e == history[i]
      safe == {p \in Changed(e.before, e.after) :
                 /\ doc[p] # e.before[p]
                 /\ (Policy = "blind" \/ doc[p] = e.after[p])
                 /\ (Policy # "history" \/ \A j \in (i+1)..Len(history) :
                      history[j].who = e.who \/ history[j].before[p] = history[j].after[p])}
  IN [p \in safe |-> e.before[p]]

\* Skip exhausted entries, then return the index on the stack and the patch.
Plan(stack) ==
  LET slots == {k \in DOMAIN stack : DOMAIN Inverse(stack[k]) # {}}
      top == CHOOSE k \in slots : \A j \in slots : j <= k
  IN IF slots = {} THEN [slot |-> 0, patch |-> [p \in {} |-> FALSE]]
     ELSE [slot |-> top, patch |-> Inverse(stack[top])]

Take(c, undo) ==
  LET src == IF undo THEN done ELSE undone
      dst == IF undo THEN undone ELSE done
      plan == Plan(src[c])
      fields == DOMAIN plan.patch
      from == [src EXCEPT ![c] = SubSeq(@, 1, plan.slot - 1)]
      to == [dst EXCEPT ![c] = Append(@, Step)]
  IN /\ plan.slot > 0
     /\ LET e == history[src[c][plan.slot]] IN
          /\ Commit(c, [p \in Props |-> IF p \in fields THEN plan.patch[p] ELSE doc[p]],
                    undo /\ fields # Changed(e.before, e.after))
          /\ roundTrip' = (~undo /\ e.partialUndo)
     /\ done' = IF undo THEN from ELSE to
     /\ undone' = IF undo THEN to ELSE from

Next ==
  /\ Step <= MaxSteps
  /\ \E c \in Copies : Edit(c) \/ Take(c, TRUE) \/ Take(c, FALSE)

\* Check both available commands, including when nothing should be available.
Exact ==
  \A c \in Copies : \A stack \in {done[c], undone[c]} :
    LET plan == Plan(stack)
        k == plan.slot
    IN /\ \A j \in (k+1)..Len(stack) : remaining[stack[j]] = {}
       /\ k > 0 =>
            LET i == stack[k] IN
              /\ remaining[i] # {}
              /\ plan.patch = [p \in remaining[i] |-> history[i].before[p]]

\* A deliberate failing check shows a partial undo actually followed by redo.
NoPartialRoundTrip == ~roundTrip
Spec == Init /\ [][Next]_vars
====================================================================
