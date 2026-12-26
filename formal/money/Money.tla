----------------------------- MODULE Money -----------------------------
EXTENDS Naturals, FiniteSets
\* What becomes of every payment for one organization, with all that can cross it in one state space: two orders the
\* provider charges by itself, two seat changes opened side by side, a plan MOGA gives and takes back, time, news that
\* comes late, again, in any order or at the same time, a delivery cut off between the space and D1, WorkOS out of
\* reach, and a checkout an older Hub left. hub/org-pay.ts orgAfter and owed, hub/space.ts applyOrgEvent, hub/billing-webhook.ts,
\* hub/orgs.ts and hub/plans.ts are the code; test/hub-money.ts walks the same rules on it.
\* Fixes: what the code does since #2266's review; none of them is the code before.
CONSTANTS Fixes, MaxNews, MaxClock, MaxEnd, Kinds
F(x) == x \in Fixes
Orders == {1,2}
Changes == {1,2}
Older == 9
\* how each order is paid for: a subscription, or once for a period
Any == {[o \in Orders |-> "sub"], [o \in Orders |-> IF o = 1 THEN "once" ELSE "sub"]}
VARIABLES clock, t, prov, pend, kind, origin, chg, base, news, answered, heard, lost, h, d, given, moved, stuck, noise
vars == <<clock,t,prov,pend,kind,origin,chg,base,news,answered,heard,lost,h,d,given,moved,stuck,noise>>
\* Period n lasts from n-1 to n. at orders the events; two may share it.
Init == /\ clock = 0 /\ t = 1 /\ kind \in Kinds
        /\ prov = [o \in Orders |-> "none"] /\ pend = [o \in Orders |-> 0]
        /\ origin = [o \in Orders |-> IF o = 1 THEN 0 ELSE 5] \* 5: not open
        /\ chg = [c \in Changes |-> 0] /\ base = [c \in Changes |-> 0]
        /\ news = {} /\ answered = {} /\ heard = {} /\ lost = {} /\ given = {} /\ moved = FALSE /\ stuck = FALSE /\ noise = FALSE
        \* the space: due, its last charge failed; til, how far each order was given; rec, receipts of changes and one-time orders; held, those a person looks at
        /\ h = [st |-> "pending", going |-> FALSE, by |-> "nobody", cur |-> 0, end |-> 0, gift |-> "no", ren |-> FALSE, due |-> FALSE, at |-> 0, sold |-> 0,
                seats |-> 0, got |-> {}, rec |-> {}, held |-> {}, dead |-> {},
                til |-> [o \in Orders |-> 0]]
        \* D1: checkouts under review, those with news applied, orders canceled, news refused and kept for a person
        /\ d = [review |-> {}, used |-> {}, dead |-> {}, refused |-> {}]
Paying(k) == k \in {"open","renew","recover","change"}
Key(m) == IF m.k = "change" THEN <<0,m.n>> ELSE IF kind[m.o] = "once" THEN <<m.o,0>> ELSE <<m.o,m.n>>
Checkout(m) == IF m.k = "change" THEN <<0,m.n>> ELSE <<m.o,0>>
State(s,now) == IF s.st = "deleted" THEN "deleted"
                ELSE IF s.gift = "on" THEN "active" ELSE IF s.gift = "over" THEN "suspended"
                ELSE IF s.st = "active" /\ s.end <= now THEN "suspended" ELSE s.st
Works(s) == State(s,clock) = "active"
\* a charge failed and the provider ended the order: the days of grace go on, and it may be paid for again
Lapsed(s) == F("grace") /\ Works(s) /\ s.gift = "no" /\ s.due /\ s.cur \in s.dead
\* stopping: canceled after a charge failed, and one on its way may still go through
Charges(o) == kind[o] = "sub" /\ prov[o] \in {"live","failing","stopping"}

------------------------------------------------------------------------
\* The provider and the customer.
Tell(k,o,n) == /\ Cardinality(news) < MaxNews
               /\ \E s \in {t,t+1} : /\ t' = s
                                     /\ news' = news \cup {[k |-> k, o |-> o, n |-> n, at |-> s]}
\* Two pieces of news of one act, each delivered by itself.
Tell2(a,b) == /\ Cardinality(news) + 2 <= MaxNews
              /\ \E s \in {t,t+1} : /\ t' = s
                                    /\ news' = news \cup {[k |-> a[1], o |-> a[2], n |-> a[3], at |-> t], [k |-> b[1], o |-> b[2], n |-> b[3], at |-> s]}
Quiet1 == UNCHANGED <<clock,kind,answered,heard,lost,h,d,given,moved,stuck,noise>>
\* beside an unpaid checkout, or once it stopped; an older Hub names no order before it
Open == /\ origin[2] = 5 /\ (State(h,clock) \in {"pending","suspended"} \/ Lapsed(h)) /\ ~(F("guard") /\ h.ren)
        /\ \E from \in {h.cur} \cup (IF h.cur # 0 THEN {Older} ELSE {}) : origin' = [origin EXCEPT ![2] = from]
        /\ UNCHANGED <<t,prov,pend,chg,base,news>> /\ Quiet1
Pay(o) == /\ origin[o] # 5 /\ prov[o] = "none" /\ clock < MaxEnd
          /\ prov' = [prov EXCEPT ![o] = IF kind[o] = "once" THEN "ended" ELSE "live"]
          /\ pend' = [pend EXCEPT ![o] = clock+1] /\ Tell("open",o,clock+1)
          /\ UNCHANGED <<origin,chg,base>> /\ Quiet1
Renew(o) == /\ Charges(o) /\ pend[o] < MaxEnd /\ pend[o] <= clock+1
            /\ LET n == (IF pend[o] > clock THEN pend[o] ELSE clock) + 1
               IN n <= MaxEnd /\ pend' = [pend EXCEPT ![o] = n] /\ Tell(IF prov[o] = "live" THEN "renew" ELSE "recover",o,n)
            /\ prov' = [prov EXCEPT ![o] = IF @ = "stopping" THEN @ ELSE "live"]
            /\ UNCHANGED <<origin,chg,base>> /\ Quiet1
Fail(o) == /\ kind[o] = "sub" /\ prov[o] = "live" /\ prov' = [prov EXCEPT ![o] = "failing"] /\ Tell("fail",o,0)
           /\ UNCHANGED <<origin,pend,chg,base>> /\ Quiet1
End(o) == /\ Charges(o) /\ prov' = [prov EXCEPT ![o] = "ended"] /\ Tell("cancel",o,0)
          /\ UNCHANGED <<origin,pend,chg,base>> /\ Quiet1
\* ended, and the news of it never comes
Vanish(o) == /\ Charges(o) /\ prov' = [prov EXCEPT ![o] = "ended"]
             /\ UNCHANGED <<t,origin,pend,chg,base,news>> /\ Quiet1
\* Its owner cancels what stopped it, or asks again: the provider answers how the order stands.
Ask == /\ F("ask") /\ h.ren /\ State(h,clock) = "suspended"
       /\ IF Charges(h.cur) THEN h' = h /\ prov' = [prov EXCEPT ![h.cur] = "stopping"]
          ELSE prov' = prov /\ h' = [h EXCEPT !.ren = FALSE, !.dead = @ \cup {h.cur}, !.st = IF h.gift = "no" THEN "suspended" ELSE @]
       /\ UNCHANGED <<clock,t,pend,kind,origin,chg,base,news,answered,heard,lost,d,given,moved,stuck,noise>>
OpenChange(c) == /\ chg[c] = 0 /\ (c = 1 \/ chg[1] # 0) /\ Works(h) /\ h.gift = "no" /\ h.cur # 0 /\ kind[h.cur] = "sub"
                 /\ chg' = [chg EXCEPT ![c] = h.cur] /\ base' = [base EXCEPT ![c] = h.seats]
                 /\ UNCHANGED <<t,prov,pend,origin,news>> /\ Quiet1
\* change c buys c more seats than it was priced from
PayChange(c) == /\ chg[c] \in Orders /\ prov[chg[c]] = "live" /\ ~\E m \in news : m.k = "change" /\ m.n = c
                /\ Tell("change",chg[c],c)
                /\ UNCHANGED <<prov,pend,origin,chg,base>> /\ Quiet1
\* The same as Waffo really does it: the change opens an order of its own for what is left of the period, and the one it
\* replaces ends, which is told too, first.
PayAnew(c) == /\ chg[c] = 1 /\ prov[1] = "live" /\ kind[2] = "sub" /\ origin[2] = 5 /\ ~\E m \in news : m.k = "change" /\ m.n = c
              /\ prov' = [prov EXCEPT ![1] = "ended", ![2] = "live"] /\ pend' = [pend EXCEPT ![2] = pend[1]]
              /\ origin' = [origin EXCEPT ![2] = 1]
              /\ Tell2(<<"cancel",1,0>>,<<"change",2,c>>)
              /\ UNCHANGED <<chg,base>> /\ Quiet1
\* A period does not end while news of money for it is still being delivered: the provider retries for 45 minutes.
Tick == /\ clock < MaxClock /\ \A m \in news \ (answered \cup lost) : Paying(m.k) => (m.k # "change" /\ m.n > clock+1)
        /\ clock' = clock+1
        /\ UNCHANGED <<t,prov,pend,kind,origin,chg,base,news,answered,heard,lost,h,d,given,moved,stuck,noise>>

------------------------------------------------------------------------
\* MOGA.
Set(s) == /\ h' = s
          /\ UNCHANGED <<clock,t,prov,pend,kind,origin,chg,base,news,answered,heard,lost,d,given,moved,stuck,noise>>
Give == /\ (State(h,clock) \in {"pending","suspended"} \/ Lapsed(h)) /\ ~(F("refuse") /\ h.ren)
        /\ Set([h EXCEPT !.st = "active", !.gift = "on"])
GiftEnds == h.gift = "on" /\ Set([h EXCEPT !.gift = "over"])
\* Before, its owner's look a week after making it deleted it as unpaid. Now looking deletes nothing (kept).
Look == /\ ~F("kept") /\ State(h,clock) = "pending" /\ d.review = {} /\ Set([h EXCEPT !.st = "deleted", !.by = "look"])
\* D1 knows the order: news of it came.
Known(o) == o \in {m.o : m \in heard}
\* Its owner deletes it. It is marked deleted first (mark), and what may still charge is canceled: every order D1 knows
\* (all), before only the one it has.
Cancels(o) == Charges(o) /\ (IF F("all") THEN Known(o) ELSE o = h.cur /\ h.ren)
Remove == /\ h.st # "deleted" /\ ~h.going
          /\ h' = IF F("mark") THEN [h EXCEPT !.st = "deleted", !.by = "owner"] ELSE [h EXCEPT !.going = TRUE]
          /\ prov' = [o \in Orders |-> IF Cancels(o) THEN "stopping" ELSE prov[o]]
          /\ UNCHANGED <<clock,t,pend,kind,origin,chg,base,news,answered,heard,lost,d,given,moved,stuck,noise>>
\* The same on a Hub with no payments set up, which can cancel nothing: only when every order D1 knows is known to be over
\* (unset), before whatever still charged.
RemoveUnset == /\ h.st # "deleted" /\ ~h.going
               /\ F("unset") => \A o \in Orders : (Known(o) /\ kind[o] = "sub") => o \in d.dead
               /\ Set([h EXCEPT !.st = "deleted", !.by = "owner"])
Gone == h.going /\ Set([h EXCEPT !.st = "deleted", !.going = FALSE, !.by = "owner"])

------------------------------------------------------------------------
\* One delivery. The space answers from its own record, then D1 is told.
Dead(o) == IF F("ended") THEN o \in h.dead ELSE o \in d.dead
Named(o) == \/ origin[o] = h.cur
            \/ F("older") /\ origin[o] = Older /\ (State(h,clock) = "suspended" \/ (F("again") /\ Lapsed(h))) /\ h.gift = "no" /\ <<o,0>> \notin d.used
\* nothing paid for stands in the way of another order
Vacant == State(h,clock) # "active" \/ h.gift = "on" \/ (F("again") /\ Lapsed(h))
Applies(m) ==
  /\ h.st # "deleted"
  /\ IF kind[m.o] = "once" THEN h.cur # m.o /\ Named(m.o) /\ Vacant /\ m.n > clock
     ELSE /\ ~Dead(m.o)
          /\ CASE m.k = "change" -> /\ h.gift = "no"
                                    /\ IF m.o = h.cur THEN Works(h) /\ m.at >= h.sold
                                       ELSE chg[m.n] = h.cur /\ h.end > clock /\ (Works(h) \/ F("anew"))
               [] m.o = h.cur -> h.gift = "no" /\ m.at >= h.at /\ (m.k \in {"open","renew"} => m.n > clock /\ m.n >= h.end)
               [] OTHER -> /\ m.k \in {"open","renew"} /\ m.n > clock /\ Named(m.o)
                           /\ Vacant
\* Money for something it never got. Old news of what it was given is not.
Owed(m) == \/ kind[m.o] = "once" \* before too
           \/ /\ F("owed")
              /\ m.k = "change" \/ (m.n > clock /\ m.n > h.til[m.o])
           \/ F("noisy") /\ ~Applies(m)
\* Changes and one-time orders always had a receipt of their own.
NeedsReceipt(m) == m.k = "change" \/ kind[m.o] = "once"
Fits(m) == m.k = "change" => base[m.n] = h.seats
After(m) ==
  LET key == Key(m)
      ended == [h EXCEPT !.dead = @ \cup {m.o}]
      bare == ~Paying(m.k)
  IN IF bare
     THEN IF m.k = "cancel"
          THEN IF m.o = h.cur /\ h.gift = "no" /\ m.at >= h.at
               THEN [ended EXCEPT !.st = IF F("grace") /\ h.due /\ Works(h) THEN @ ELSE "suspended", !.ren = FALSE, !.at = m.at]
               ELSE IF m.o = h.cur /\ h.gift # "no" /\ m.at >= h.at THEN [ended EXCEPT !.ren = FALSE] ELSE ended
          ELSE IF Applies(m) /\ m.o = h.cur
               \* before: news of a failed charge after it stopped was kept as a canceled subscription
               THEN [h EXCEPT !.at = m.at, !.due = TRUE, !.ren = F("failing") \/ State(h,clock) # "suspended"] ELSE h
     ELSE IF key \in h.held \/ (key \in h.rec /\ NeedsReceipt(m)) \/ (F("once") /\ m.k # "change" /\ m.n <= h.til[m.o]) THEN h
     ELSE IF Applies(m) /\ Fits(m)
     THEN IF m.k = "change"
          THEN LET s == [h EXCEPT !.seats = base[m.n] + m.n, !.sold = m.at, !.got = @ \cup {m.n}, !.rec = @ \cup {key}]
               IN IF m.o = h.cur THEN s
                  ELSE [s EXCEPT !.st = "active", !.cur = m.o, !.ren = TRUE, !.due = FALSE, !.at = m.at, !.til[m.o] = h.end]
          ELSE [h EXCEPT !.st = "active", !.cur = m.o, !.gift = "no", !.due = FALSE, !.ren = (kind[m.o] = "sub"), !.at = m.at,
                         !.end = m.n, !.rec = @ \cup {key}, !.til[m.o] = m.n,
                         !.seats = IF m.o = h.cur THEN @ ELSE 1, !.sold = IF m.o = h.cur THEN @ ELSE m.at]
     ELSE IF Owed(m) \/ (Applies(m) /\ ~Fits(m)) THEN [h EXCEPT !.held = @ \cup {key}] ELSE h
Gives(s,m) == \/ m.k = "change" /\ m.n \in s.got
              \/ m.k \in {"open","renew","recover"} /\ s.cur = m.o /\ s.gift = "no" /\ State(s,clock) = "active" /\ s.end >= m.n
NeedsWorkOS(m) == Paying(m.k) /\ (m.k = "change" \/ kind[m.o] = "once") /\ Key(m) \notin h.rec \cup h.held
\* D1 named the order, and its space, or WorkOS, could not be asked.
Unheard(m) == Paying(m.k) /\ Key(m) \notin h.rec \cup h.held
\* A change of seats with an order of its own waits with it: whoever looks may still give it.
Idle(m,s) == m.k # "change" /\ kind[m.o] = "sub" /\ (m.o # s.cur \/ s.st = "deleted") /\ (m.o = 2 => origin[2] # 1 \/ chg[1] # 1)
Deliver(m,how) ==
  /\ m \in news \ lost
  /\ how = "down" => Unheard(m)
  /\ heard' = IF Paying(m.k) THEN heard \cup {m} ELSE heard
  /\ LET s == IF how = "down" THEN h ELSE After(m)
         was == Key(m) \in h.held
         holds == Paying(m.k) /\ Key(m) \in s.held
         took == Paying(m.k) /\ Key(m) \in s.rec
     IN /\ h' = s
        /\ given' = given \cup {q \in news : Paying(q.k) /\ Gives(s,q)}
        /\ d' = IF how = "down" THEN [d EXCEPT !.refused = IF F("refused") THEN @ \cup {m} ELSE @] ELSE IF how # "whole" THEN d
                ELSE [review |-> (IF ~F("sticky") /\ took THEN d.review \ {Checkout(m)} ELSE d.review)
                                   \cup (IF holds /\ (F("told") \/ ~was \/ NeedsReceipt(m)) THEN {Checkout(m)} ELSE {}),
                      used |-> IF took THEN d.used \cup {Checkout(m)} ELSE d.used,
                      dead |-> IF m.k = "cancel" THEN d.dead \cup {m.o} ELSE d.dead,
                      refused |-> d.refused \ {m}]
        \* what an order that pays for nothing took is looked at, and it is canceled at the provider
        /\ prov' = IF F("idle") /\ how = "whole" /\ holds /\ Idle(m,s) /\ Charges(m.o) THEN [prov EXCEPT ![m.o] = "stopping"] ELSE prov
        /\ moved' = (moved \/ (Paying(m.k) /\ m \in answered /\ s # h))
        /\ noise' = (noise \/ (holds /\ ~was /\ m \in given'))
        /\ stuck' = (stuck \/ (holds /\ ~was /\ m.k = "open" /\ (State(h,clock) = "suspended" \/ Lapsed(h)) /\ h.gift = "no"
                               /\ ~Dead(m.o) /\ m.n > clock /\ origin[m.o] \in {h.cur,Older})
                           \/ (holds /\ ~was /\ m.k = "change" /\ m.o # h.cur /\ chg[m.n] = h.cur /\ Fits(m) /\ h.gift = "no"
                               /\ h.st # "deleted" /\ ~Dead(m.o) /\ h.end > clock))
  /\ answered' = IF how = "whole" THEN answered \cup {m} ELSE answered
  /\ UNCHANGED <<clock,t,pend,kind,origin,chg,base,news,lost>>
\* WorkOS stayed out of reach for as long as the provider retried.
Lose(m) == /\ m \in heard \ (answered \cup lost) /\ NeedsWorkOS(m) /\ lost = {} /\ lost' = lost \cup {m}
           /\ UNCHANGED <<clock,t,prov,pend,kind,origin,chg,base,news,answered,heard,h,d,given,moved,stuck,noise>>

Next == \/ Open \/ Ask \/ Tick \/ Give \/ GiftEnds \/ Look \/ Remove \/ RemoveUnset \/ Gone
        \/ \E o \in Orders : Pay(o) \/ Renew(o) \/ Fail(o) \/ End(o) \/ Vanish(o)
        \/ \E c \in Changes : OpenChange(c) \/ PayChange(c) \/ PayAnew(c)
        \/ \E m \in news : Lose(m) \/ \E how \in {"whole","cut","down"} : Deliver(m,how)
Spec == Init /\ [][Next]_vars
\* Fair: the provider delivers again until it is answered or gives up. Nothing else has to happen.
Arrives == \E m \in news \ (answered \cup lost) : Deliver(m,"whole")
Fair == Spec /\ WF_vars(Arrives)
\* Helped: its owner does what the Hub tells them, and what is canceled ends some day, told or not.
Helped == Spec /\ WF_vars(Ask) /\ \A o \in Orders : WF_vars(prov[o] = "stopping" /\ (Vanish(o) \/ End(o)))
------------------------------------------------------------------------
Money == {m \in news : Paying(m.k)}
\* 1. What was answered for is given or looked at, and D1 says which.
Paid == \A m \in answered \cap Money : m \in given \/ Key(m) \in h.held
Told == \A m \in answered \cap Money : Key(m) \in h.held => Checkout(m) \in d.review
\* 2. A repeat moves nothing, and nobody looks at what was given.
Once == ~moved
Quiet == ~noise
\* 3. No plan by hand while the order it has may still charge.
Alone == h.gift = "on" => (h.cur = 0 \/ ~Charges(h.cur))
\* 4. The end paid for never moves back.
Kept == [][h'.cur = h.cur => h'.end >= h.end]_vars
\* 5. Only its owner deletes it, paid for or not: a payment may always be on its way. Nothing D1 knows of goes on
\* charging for one that is gone.
Safe == h.by # "look"
Clear == [][(h.st # "deleted" /\ h'.st = "deleted") => \A o \in Orders : ~(Known(o) /\ prov'[o] \in {"live","failing"})]_vars
\* 6. The seats paid for and given are there, and nothing works unpaid.
Seats == (Works(h) /\ h.gift = "no") => h.seats >= 1 /\ \A c \in h.got : chg[c] = h.cur => h.seats >= base[c]+c
\* the order paying now took over from o by a change of seats, and with it what o was paid until
Took(o) == \E c \in h.got : chg[c] = o /\ o # h.cur /\ origin[h.cur] = o
Free == (Works(h) /\ h.gift = "no") => \E m \in given : m.k # "change" /\ m.n >= h.end /\ (m.o = h.cur \/ Took(m.o))
\* A checkout, an older Hub's too, opens an organization that stopped, or is in the days after its order ended; so does a
\* paid change of seats with an order of its own, once the order it replaces ended.
Opens == ~stuck
\* Nothing brings back an order the space heard the end of.
Ends == [][\A o \in h.dead : ~(h'.cur = o /\ h'.gift = "no" /\ h'.st = "active" /\ (h.cur # o \/ h.st # "active"))]_vars
\* 7. Nothing is sold while the order that stopped may still charge.
Sold == [][(origin'[2] # origin[2] /\ prov'[2] = "none") => (h.cur = 0 \/ ~Charges(h.cur))]_vars
\* 8. One that stopped can be paid for again some day, or works.
Back == (State(h,clock) = "suspended" /\ h.ren) ~> (~h.ren \/ State(h,clock) # "suspended")
\* A payment lost to an outage is kept for a person (hub/billing-review.ts).
Traced == \A m \in lost : m \in given \/ Checkout(m) \in d.review \/ m \in d.refused
\* In the end everything paid is given, looked at, or lost to an outage.
Settles == <>[](\A m \in Money : m \in given \/ m \in lost \/ (Key(m) \in h.held /\ Checkout(m) \in d.review))
------------------------------------------------------------------------
\* A charge that failed, the end of its order and another one take four pieces of news: looked at with no seat changes
\* and no owner who leaves, which the three of Money cross with everything else.
Lean == chg' = chg /\ h'.st # "deleted" /\ ~h'.going
\* What becomes of the order a change of seats opened: its own charges and end cross the news of the change and of the
\* order before it, four pieces in all, with one change and nothing given, deleted or lost.
Swap == chg'[2] = 0 /\ h'.gift = "no" /\ h'.st # "deleted" /\ ~h'.going /\ lost' = {} /\ (prov'[2] # "none" => origin'[2] = 1 /\ chg'[1] = 1)
------------------------------------------------------------------------
\* 9. Two checkouts opened before either was paid can both be: the second is looked at (Paid), and once its news is taken it
\* charges no more.
Single == \A m \in answered \cap Money : (Key(m) \in h.held /\ Idle(m,h)) => prov[m.o] \notin {"live","failing"}
========================================================================
