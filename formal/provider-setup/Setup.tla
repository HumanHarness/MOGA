---------------------------- MODULE Setup ----------------------------
\* Setting up a model service in the Studio (studio/features/provider-setup.ts, the SETUP table): pick a service, type
\* its key (a custom one: its address), pick a model, press connect. Connect sends what the form holds to set_provider,
\* which saves it at once and answers, later, whether the api engine is ready and if not what it still needs; the
\* person may pick another service or press again before the answer lands, and answers land in any order. Three guards,
\* each a constant so a config can turn one off:
\*   Reason   the form says the piece the service named as missing; without it, any answer that is not ready says
\*            还差一个 key (the bug: a custom service with its key kept but no model said the key was missing)
\*   Stamp    an answer counts only for the last ask, while the service it was asked for is still the one picked
\*   Typed    a model id can be typed for a custom service (step 3's model ID field, kept by set_provider); without it
\*            a model can only be picked from the service's list, and a custom service that lists none (ListEmpty) can
\*            never be ready
EXTENDS Naturals

CONSTANTS MaxPicks, MaxAsks, Reason, Stamp, Typed, ListEmpty

Svcs == {"glm", "custom"}
Needs == {"key", "url", "model", "none"}
Empty == [key |-> FALSE, url |-> FALSE, model |-> FALSE]

VARIABLES svc, form, saved, ask, msgs, st, picks, asks

vars == <<svc, form, saved, ask, msgs, st, picks, asks>>

\* what a service still needs with these settings, in the order the setup asks (agent/providers.ts active)
NeedOf(v, s) ==
  IF ~s.key THEN "key"
  ELSE IF v = "custom" /\ ~s.url THEN "url"
  ELSE IF ~s.model THEN "model"
  ELSE "none"

\* whether the service lists models the person can pick (and set_provider picks the first of)
Lists(v) == v = "glm" \/ ~ListEmpty

\* st: the setup's state (SETUP); need for missing, n the ask for checking
Init ==
  /\ svc = "glm" /\ form = Empty /\ saved = [v \in Svcs |-> Empty]
  /\ ask = 0 /\ msgs = {} /\ st = [s |-> "editing", need |-> "none", n |-> 0]
  /\ picks = 0 /\ asks = 0

\* SETUP's moves, as the module moves them
Can(from, to) ==
  \/ from = "editing" /\ to = "checking"
  \/ from = "checking" /\ to \in {"ready", "missing", "checking", "editing"}
  \/ from \in {"ready", "missing"} /\ to \in {"editing", "checking"}

Pick(v) ==
  /\ picks < MaxPicks /\ v # svc
  /\ svc' = v /\ form' = Empty /\ picks' = picks + 1
  /\ st' = [s |-> "editing", need |-> "none", n |-> 0]
  /\ UNCHANGED <<saved, ask, msgs, asks>>

TypeKey ==
  /\ ~form.key /\ form' = [form EXCEPT !.key = TRUE]
  /\ UNCHANGED <<svc, saved, ask, msgs, st, picks, asks>>
TypeUrl ==
  /\ svc = "custom" /\ ~form.url /\ form' = [form EXCEPT !.url = TRUE]
  /\ UNCHANGED <<svc, saved, ask, msgs, st, picks, asks>>
\* from the list, or (Typed) a custom service's model id typed
PickModel ==
  /\ ~form.model /\ (Lists(svc) \/ (Typed /\ svc = "custom"))
  /\ form' = [form EXCEPT !.model = TRUE]
  /\ UNCHANGED <<svc, saved, ask, msgs, st, picks, asks>>

\* connect: set_provider saves what the form holds (a custom service's address as typed, a key or model kept when none
\* is given, a listing service's first model when none is chosen) and its answer is on its way
\* the form holds every piece the service picked needs
Complete == form.key /\ (svc # "custom" \/ form.url) /\ form.model

\* connect pressed early (bounded), or with every piece in (once more after each pick, and while not checking)
Save ==
  /\ \/ asks < MaxAsks
     \/ Complete /\ st.s \in {"editing", "missing"} /\ asks < MaxAsks + MaxPicks + 2
  /\ LET old == saved[svc]
         k == form.key \/ old.key
         s == [key |-> k,
               url |-> IF svc = "custom" THEN form.url ELSE TRUE,
               model |-> form.model \/ old.model \/ (k /\ Lists(svc))]
     IN /\ saved' = [saved EXCEPT ![svc] = s]
        /\ msgs' = msgs \cup {[n |-> ask + 1, v |-> svc, need |-> NeedOf(svc, s)]}
  /\ ask' = ask + 1 /\ asks' = asks + 1
  /\ st' = [s |-> "checking", need |-> "none", n |-> ask + 1]
  /\ UNCHANGED <<svc, form, picks>>

\* an answer lands: with Stamp only the one for the ask still waited for counts
Land(m) ==
  /\ m \in msgs
  /\ msgs' = msgs \ {m}
  /\ IF Stamp /\ ~(st.s = "checking" /\ st.n = m.n)
       THEN UNCHANGED st
       ELSE st' = IF m.need = "none" THEN [s |-> "ready", need |-> "none", n |-> 0]
                  ELSE [s |-> "missing", need |-> IF Reason THEN m.need ELSE "key", n |-> 0]
  /\ UNCHANGED <<svc, form, saved, ask, picks, asks>>

Next ==
  \/ \E v \in Svcs : Pick(v)
  \/ TypeKey \/ TypeUrl \/ PickModel \/ Save
  \/ \E m \in msgs : Land(m)

\* the person fills every step and presses connect; every answer lands
Fair ==
  /\ WF_vars(TypeKey) /\ WF_vars(TypeUrl) /\ WF_vars(PickModel)
  /\ WF_vars(Complete /\ st.s \in {"editing", "missing"} /\ Save)
  /\ WF_vars(\E m \in msgs : Land(m))

Spec == Init /\ [][Next]_vars /\ Fair

TypeOK ==
  /\ st.s \in {"editing", "checking", "ready", "missing"} /\ st.need \in Needs
  /\ svc \in Svcs

\* every move is one SETUP has
Moves == [][st'.s # st.s \/ st'.s = "checking" => Can(st.s, st'.s)]_vars

\* safety: what the form says of the service picked now is true of what is saved for it: ready only when nothing is
\* missing, and a missing piece the one really missing
Truthful ==
  /\ st.s = "ready" => NeedOf(svc, saved[svc]) = "none"
  /\ st.s = "missing" => NeedOf(svc, saved[svc]) = st.need

\* a person who fills every step comes to a service that is ready
Connects == <>(st.s = "ready")
=============================================================================
