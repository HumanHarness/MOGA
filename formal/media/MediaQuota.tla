---- MODULE MediaQuota ----
\* One large media file F, added on device A, in a live-synced project whose space is nearly full; device B is a
\* browser that wants it. docs/decisions/sync.md#media-quota is the design, and each switch below turns one of its
\* parts off, so a config can show what breaks without it (check.mjs says which).
\*   Reserve       A reserves F's whole size in the space before sending a chunk, and is refused at once when it does
\*                 not fit (the code before: each chunk is let in while the space's linked bytes are under the quota,
\*                 and chunks only count once the room links them, so a file of any size goes up and the room links it)
\*   TellRoom      a refused upload is told to the room, on F's entry (upload: over-quota), so every copy says why
\*   SweepGuard    the daily sweep leaves a reserved upload's chunks alone (before: any chunk not yet linked and an
\*                 hour old goes, though a slow upload is still sending the rest)
\*   EvictGuard    a device drops its copy of F only while the cloud has every chunk of the version the room names
\*   ProxyExport   an export may read the proxy (it must not: a proxy is for looking, the original is for the film)
\*   Offload       devices drop copies at all (the browser's least-recently-used cache, A's "free up space")
EXTENDS Naturals, FiniteSets

CONSTANTS Reserve, TellRoom, SweepGuard, EvictGuard, ProxyExport, Offload

Quota  == 3            \* the space's quota, in chunks
Chunks == {"c1", "c2"} \* F's chunks: F is 2 units, the space holds 2 units of other things at first

VARIABLES
  other,    \* the space's other bytes: 2, or 0 once the person frees space (deletes a project, upgrades)
  linked,   \* F's chunks the room links in the space (counted)
  reserved, \* A holds a reservation for F's size
  stored,   \* F's chunks in R2
  sent,     \* the chunks A believes it sent
  aUp,      \* A's upload: idle, sending, refused, done
  roomBytes,\* the room names F's bytes (the change that points at them is applied)
  roomUp,   \* what F's entry tells every copy: none, uploading, overQuota, done
  aDisk,    \* A still has F on its disk
  proxy,    \* F's proxy is in the cloud
  b,        \* B's copy: none, downloading, ready, proxy, evicted
  bExport,  \* what B's last export read: none, orig, proxy
  expired   \* A's reservation lapsed once (A away a day)

vars == <<other, linked, reserved, stored, sent, aUp, roomBytes, roomUp, aDisk, proxy, b, bExport, expired>>

Used == other + Cardinality(linked) + (IF reserved THEN Cardinality(Chunks \ linked) ELSE 0)

Init ==
  /\ other = 2 /\ linked = {} /\ reserved = FALSE /\ stored = {} /\ sent = {}
  /\ aUp = "idle" /\ roomBytes = FALSE /\ roomUp = "none" /\ aDisk = TRUE /\ proxy = FALSE
  /\ b = "none" /\ bExport = "none" /\ expired = FALSE

\* ---- A uploads ----
\* the design: reserve the whole file first, or be refused at once (and say so on the entry)
AReserve ==
  /\ Reserve /\ aUp = "idle" /\ ~roomBytes /\ aDisk
  /\ IF other + Cardinality(Chunks) <= Quota
       THEN /\ reserved' = TRUE /\ aUp' = "sending" /\ roomUp' = "uploading"
            /\ sent' = sent \cap stored   \* asks which chunks the Hub lacks
       ELSE /\ aUp' = "refused" /\ UNCHANGED <<reserved, sent>>
            /\ roomUp' = IF TellRoom THEN "overQuota" ELSE roomUp
  /\ UNCHANGED <<other, linked, stored, roomBytes, aDisk, proxy, b, bExport, expired>>

\* the code before: start at once, asking only which chunks the Hub lacks
AStart ==
  /\ ~Reserve /\ aUp = "idle" /\ ~roomBytes /\ aDisk
  /\ aUp' = "sending" /\ roomUp' = "uploading" /\ sent' = sent \cap stored
  /\ UNCHANGED <<other, linked, reserved, stored, roomBytes, aDisk, proxy, b, bExport, expired>>

\* one chunk: with a reservation it always fits; before, it is let in while the linked bytes are under the quota
ASends(c) ==
  /\ aUp = "sending" /\ c \notin sent
  /\ IF Reserve \/ Used < Quota
       THEN /\ stored' = stored \cup {c} /\ sent' = sent \cup {c} /\ UNCHANGED <<aUp, roomUp>>
       ELSE /\ aUp' = "refused" /\ UNCHANGED <<stored, sent>>
            /\ roomUp' = IF TellRoom THEN "overQuota" ELSE roomUp
  /\ UNCHANGED <<other, linked, reserved, roomBytes, aDisk, proxy, b, bExport, expired>>

\* every chunk sent: the change naming F's bytes goes to the room, which links the chunks it finds
ACommits ==
  /\ aUp = "sending" /\ sent = Chunks
  /\ linked' = Chunks \cap stored /\ roomBytes' = TRUE /\ roomUp' = "done" /\ aUp' = "done" /\ reserved' = FALSE
  /\ UNCHANGED <<other, stored, sent, aDisk, proxy, b, bExport, expired>>

\* refused: tries again later (every 30 s)
ARetries ==
  /\ aUp = "refused" /\ aUp' = "idle"
  /\ UNCHANGED <<other, linked, reserved, stored, sent, roomBytes, roomUp, aDisk, proxy, b, bExport, expired>>

\* A away a day: its reservation lapses, and it reserves again when back
ALapses ==
  /\ reserved /\ aUp = "sending" /\ ~expired
  /\ reserved' = FALSE /\ aUp' = "idle" /\ expired' = TRUE
  /\ UNCHANGED <<other, linked, stored, sent, roomBytes, roomUp, aDisk, proxy, b, bExport>>

\* A sends F's proxy (small, counted apart): other copies can look while the original waits for room
AProxies ==
  /\ aUp \in {"sending", "refused"} /\ ~proxy /\ aDisk
  /\ proxy' = TRUE
  /\ UNCHANGED <<other, linked, reserved, stored, sent, aUp, roomBytes, roomUp, aDisk, b, bExport, expired>>

\* the person frees space or upgrades
Frees ==
  /\ other = 2 /\ other' = 0
  /\ UNCHANGED <<linked, reserved, stored, sent, aUp, roomBytes, roomUp, aDisk, proxy, b, bExport, expired>>

\* the daily sweep: a chunk no space holds, an hour old
Sweeps(c) ==
  /\ c \in stored /\ c \notin linked /\ (SweepGuard => ~reserved)
  /\ stored' = stored \ {c}
  /\ UNCHANGED <<other, linked, reserved, sent, aUp, roomBytes, roomUp, aDisk, proxy, b, bExport, expired>>

CloudWhole == roomBytes /\ Chunks \subseteq stored /\ linked = Chunks

\* A frees its own disk ("free up space")
AOffloads ==
  /\ Offload /\ aDisk /\ (EvictGuard => CloudWhole)
  /\ aDisk' = FALSE
  /\ UNCHANGED <<other, linked, reserved, stored, sent, aUp, roomBytes, roomUp, proxy, b, bExport, expired>>

\* ---- B, a browser ----
BDownloads ==
  /\ roomBytes /\ b \in {"none", "proxy", "evicted"}
  /\ b' = "downloading"
  /\ UNCHANGED <<other, linked, reserved, stored, sent, aUp, roomBytes, roomUp, aDisk, proxy, bExport, expired>>

BFinishes ==
  /\ b = "downloading" /\ Chunks \subseteq stored
  /\ b' = "ready"
  /\ UNCHANGED <<other, linked, reserved, stored, sent, aUp, roomBytes, roomUp, aDisk, proxy, bExport, expired>>

BTakesProxy ==
  /\ proxy /\ b \in {"none", "evicted"}
  /\ b' = "proxy"
  /\ UNCHANGED <<other, linked, reserved, stored, sent, aUp, roomBytes, roomUp, aDisk, proxy, bExport, expired>>

BEvicts ==
  /\ Offload /\ b = "ready" /\ (EvictGuard => CloudWhole)
  /\ b' = "evicted"
  /\ UNCHANGED <<other, linked, reserved, stored, sent, aUp, roomBytes, roomUp, aDisk, proxy, bExport, expired>>

BExports ==
  /\ \/ b = "ready" /\ bExport' = "orig"
     \/ b = "proxy" /\ ProxyExport /\ bExport' = "proxy"
  /\ UNCHANGED <<other, linked, reserved, stored, sent, aUp, roomBytes, roomUp, aDisk, proxy, b, expired>>

ANext ==
  AReserve \/ AStart \/ (\E c \in Chunks : ASends(c)) \/ ACommits \/ ARetries \/ AProxies \/ AOffloads
BNext == BDownloads \/ BFinishes \/ BTakesProxy \/ BEvicts \/ BExports

Next == ANext \/ ALapses \/ Frees \/ (\E c \in Chunks : Sweeps(c)) \/ BNext

Spec == Init /\ [][Next]_vars
FairSpec == Spec /\ WF_vars(AReserve) /\ WF_vars(AStart) /\ WF_vars(\E c \in Chunks : ASends(c))
              /\ WF_vars(ACommits) /\ WF_vars(ARetries) /\ WF_vars(BDownloads) /\ WF_vars(BFinishes)

\* ---- rules ----
\* the space never keeps more than its quota (reservations included)
WithinQuota == Used <= Quota
\* the room never names bytes the cloud lacks (no copy is told of a file it cannot fetch)
NoDangling == roomBytes => Chunks \subseteq stored
\* a refused upload is never silent: the entry says why, so other copies show 只在 A 上 · 空间不足, not 缺失
NoSilentHalfSync == aUp = "refused" => roomUp = "overQuota"
\* the file can always be got back: A still has it, or the cloud has all of it
NothingLost == aDisk \/ CloudWhole
\* a film is only ever made from the original
NeverExportProxy == bExport # "proxy"
\* once there is room, F reaches the cloud and B gets it
Arrives == (other = 0) ~> (roomBytes /\ b \in {"ready", "evicted"})
====
