-------------------------- MODULE Periods --------------------------
EXTENDS Naturals, FiniteSets
\* One checkout, optionally gifted before payment. End 0 is expired.
\* Two prepaid extensions opened against one root can arrive in either
\* order under distinct delivery IDs. A retired root cannot add time.
VARIABLES method, gift, paidThrough, receipts, delivered, canceled
vars == <<method, gift, paidThrough, receipts, delivered, canceled>>
Init == /\ method \in {"prepaid", "subscription"}
        /\ gift \in BOOLEAN /\ paidThrough = 0 /\ receipts = {}
        /\ delivered = {} /\ canceled = FALSE
Prepay(id,root) ==
  /\ method = "prepaid"
  /\ IF root = "current" /\ id \notin receipts
     THEN /\ receipts' = receipts \cup {id} /\ paidThrough' = paidThrough + 1
          /\ gift' = FALSE
     ELSE UNCHANGED <<receipts, paidThrough, gift>>
  /\ UNCHANGED <<method, delivered, canceled>>
Period(n) ==
  /\ method = "subscription" /\ ~canceled
  /\ delivered' = delivered \cup {n}
  /\ IF n > 0 /\ n >= paidThrough
     THEN /\ paidThrough' = n /\ gift' = FALSE
     ELSE UNCHANGED <<paidThrough, gift>>
  /\ UNCHANGED <<method, receipts, canceled>>
Cancel == /\ method = "subscription" /\ paidThrough > 0 /\ canceled' = TRUE
          /\ UNCHANGED <<method, receipts, delivered, paidThrough, gift>>
Next == \/ \E id \in {1,2} : Prepay(id,"current")
        \/ Prepay(3,"retired")
        \/ \E n \in 0..2 : Period(n)
        \/ Cancel
Spec == Init /\ [][Next]_vars
Correct == /\ receipts \subseteq {1,2}
           /\ (method = "prepaid" => paidThrough = Cardinality(receipts))
           /\ (method = "subscription" =>
                paidThrough = (IF 2 \in delivered THEN 2 ELSE IF 1 \in delivered THEN 1 ELSE 0))
           /\ (paidThrough > 0 => ~gift)
KeepGift == [][(gift /\ paidThrough' = 0) => gift']_vars
Credit == [][(Prepay(1,"current") => 1 \in receipts') /\
             (Prepay(2,"current") => 2 \in receipts')]_vars
====================================================================
