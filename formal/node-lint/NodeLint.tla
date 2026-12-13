------------------------------- MODULE NodeLint -------------------------------
\* A layer's graph of nodes under the Studio's writes (docs/decisions/nodes.md, sections 6 to 8; the engine's lint is
\* engine/format/src/format.rs, `drawn`, `inputs`, `unresolved`). Nothing in a layer is implicit: `Draw`'s list names what is
\* drawn, and each node names the nodes it takes (`in={[ref(..)]}`), each written above it. The Studio's operations
\* (add_nodes, delete_nodes, link_nodes, unlink_nodes, order_nodes, and taking a node out of Draw's list or putting it
\* back) each refuse what lint would refuse, and write every wire they make in the file, so after any of them:
\*
\*   N1  every reference names a node of the layer (an input, an entry of Draw's list)
\*   N2  the references have no loop, and each input is written above the node that takes it
\*   N3  every port holds inputs of its type, as many as it takes (a Union takes one Path or more)
\*   N5  every node is drawn (in Draw's list) or taken by a node, unless the person took it out of Draw's list
\*       (it is then shown as 未使用, never silently)
\*
\* Three nodes, of three kinds: a shape (a Path), a text (a Vector: no Union takes it) and a union (takes Paths, gives
\* a Path). An agent's own writes are not modelled here: lint reads whatever it wrote, and an error there stops only
\* its layer (the oracle in format.rs, `an_error_in_a_layer_stops_only_that_layer`).
\*
\* Each switch below is the guard or the write that keeps one rule; a config that turns one off must break its rule.
EXTENDS Naturals, Sequences, FiniteSets

CONSTANTS Nodes,
  GuardType,    \* link_nodes, add_nodes refuse an input of the wrong type
  GuardCycle,   \* link_nodes refuses a wire that would loop
  GuardArity,   \* delete_nodes, unlink_nodes refuse to leave a port short
  OrderMove,    \* link_nodes moves an input above the node that takes it (and what it takes above it)
  WireOnAdd,    \* add_nodes writes the new node into Draw's list
  ReturnInputs  \* a node no longer taken (its consumer deleted, the wire cut) goes back into Draw's list

Kinds == {"shape", "text", "union"}

VARIABLES live, kind, ins, order, draw, chosen
vars == <<live, kind, ins, order, draw, chosen>>

Path(n) == kind[n] \in {"shape", "union"}
Pos(o, n) == CHOOSE i \in 1..Len(o) : o[i] = n
RECURSIVE Up(_, _)
\* the nodes a set of nodes takes, followed through every wire
Up(S, k) == IF k = 0 THEN S ELSE Up(S \cup UNION {ins[x] : x \in S}, k - 1)
Upstream(n) == Up(ins[n], Cardinality(Nodes))
Takers(n) == {d \in live : n \in ins[d]}
Orders(S) == {o \in [1..Cardinality(S) -> S] : \A i, j \in 1..Cardinality(S) : i # j => o[i] # o[j]}
\* source orders of the live nodes in which every input is above the node that takes it, under the wires `w`
Topo(S, w) == {o \in Orders(S) : \A d \in S : \A s \in w[d] \cap S : Pos(o, s) < Pos(o, d)}

TypeOK ==
  /\ live \subseteq Nodes
  /\ kind \in [Nodes -> Kinds]
  /\ ins \in [Nodes -> SUBSET Nodes]
  /\ draw \subseteq Nodes
  /\ chosen \subseteq Nodes
  /\ Len(order) = Cardinality(live) /\ \A n \in live : \E i \in 1..Len(order) : order[i] = n

Init ==
  /\ live = {} /\ kind = [n \in Nodes |-> "shape"] /\ ins = [n \in Nodes |-> {}]
  /\ order = << >> /\ draw = {} /\ chosen = {}

\* a shape or a text: written last, into Draw's list
AddLeaf(n, k) ==
  /\ n \notin live
  /\ live' = live \cup {n}
  /\ kind' = [kind EXCEPT ![n] = k]
  /\ ins' = [ins EXCEPT ![n] = {}]
  /\ order' = Append(order, n)
  /\ draw' = IF WireOnAdd THEN draw \cup {n} ELSE draw
  /\ UNCHANGED chosen

\* a union of the picked nodes: they are taken (out of Draw's list), it is drawn in their place
AddUnion(n, S) ==
  /\ n \notin live /\ S # {} /\ S \subseteq live
  /\ GuardType => \A s \in S : Path(s)
  /\ live' = live \cup {n}
  /\ kind' = [kind EXCEPT ![n] = "union"]
  /\ ins' = [ins EXCEPT ![n] = S]
  /\ order' = Append(order, n)
  /\ draw' = (draw \ S) \cup (IF WireOnAdd THEN {n} ELSE {})
  /\ chosen' = chosen \ S

Delete(n) ==
  /\ n \in live
  /\ GuardArity => \A d \in Takers(n) : Cardinality(ins[d]) > 1
  /\ LET freed == {s \in ins[n] : Takers(s) = {n}}
     IN /\ live' = live \ {n}
        /\ ins' = [x \in Nodes |-> IF x = n THEN {} ELSE ins[x] \ {n}]
        /\ order' = SelectSeq(order, LAMBDA x : x # n)
        /\ draw' = (draw \ {n}) \cup (IF ReturnInputs THEN freed ELSE {})
        /\ chosen' = chosen \ {n}
        /\ UNCHANGED kind

Link(s, d) ==
  /\ s \in live /\ d \in live /\ s # d /\ kind[d] = "union" /\ s \notin ins[d]
  /\ GuardType => Path(s)
  /\ GuardCycle => d \notin Upstream(s)
  /\ ins' = [ins EXCEPT ![d] = @ \cup {s}]
  /\ order' = IF OrderMove /\ Topo(live, ins') # {} THEN CHOOSE o \in Topo(live, ins') : TRUE ELSE order
  /\ draw' = draw \ {s}
  /\ chosen' = chosen \ {s}
  /\ UNCHANGED <<live, kind>>

Unlink(s, d) ==
  /\ d \in live /\ s \in ins[d]
  /\ GuardArity => Cardinality(ins[d]) > 1
  /\ ins' = [ins EXCEPT ![d] = @ \ {s}]
  /\ draw' = IF ReturnInputs /\ Takers(s) = {d} THEN draw \cup {s} ELSE draw
  /\ UNCHANGED <<live, kind, order, chosen>>

\* the person takes a node out of Draw's list (the × on its entry): it is not drawn, and shown as 未使用
Undraw(n) ==
  /\ n \in draw
  /\ draw' = draw \ {n} /\ chosen' = chosen \cup {n}
  /\ UNCHANGED <<live, kind, ins, order>>

Redraw(n) ==
  /\ n \in live \ draw
  /\ draw' = draw \cup {n} /\ chosen' = chosen \ {n}
  /\ UNCHANGED <<live, kind, ins, order>>

Next ==
  \/ \E n \in Nodes, k \in {"shape", "text"} : AddLeaf(n, k)
  \/ \E n \in Nodes, S \in SUBSET Nodes : AddUnion(n, S)
  \/ \E n \in Nodes : Delete(n) \/ Undraw(n) \/ Redraw(n)
  \/ \E s, d \in Nodes : Link(s, d) \/ Unlink(s, d)

Spec == Init /\ [][Next]_vars

N1 == draw \subseteq live /\ \A d \in live : ins[d] \subseteq live
N2 == \A d \in live : d \notin Upstream(d) /\ \A s \in ins[d] : Pos(order, s) < Pos(order, d)
N3 == \A d \in live : kind[d] = "union" => ins[d] # {} /\ \A s \in ins[d] : Path(s)
N5 == \A n \in live : n \in draw \/ Takers(n) # {} \/ n \in chosen
===============================================================================
