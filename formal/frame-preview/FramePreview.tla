---------------------------- MODULE FramePreview ----------------------------
EXTENDS Naturals, FiniteSets
\* The macOS lossless frame preview (runtime/preview-frames.ts, ops/preview-rgba.ts,
\* ops/registry/bake.ts). Frame 1 is unchanged by the edit and keeps its address;
\* frame 2 moves, so each revision has its own address. A file's name is the
\* content address of its cold picture (formal/bake-cache proves the key side).
\* Two encodings share the directory: legacy Zstandard and row-predicted MUP1.
\* Pruning, RAM eviction, late manifests, late reads and stale capture jobs
\* interleave freely. Constants switch on known-wrong variants.
CONSTANTS NoSegmentFilter, LateLabel, TornNoCheck, FormatBlind
VARIABLES rev, ph, disk, ram, part, net, reads, shown
vars == <<rev, ph, disk, ram, part, net, reads, shown>>

Revs == {1, 2}
Frames == {1, 2}
Codecs == {"zstd", "mup1"}
Null == <<0, 0>>
Garbage == <<9, 9>>
Hidden == [frame |-> 0, pic |-> Null]
Name(r, f) == IF f = 1 THEN <<0, 1>> ELSE <<r, 2>>
Names == {Name(r, f) : r \in Revs, f \in Frames}
FrameOf(n) == n[2]
\* A disk entry: its name, encoding and whether every byte was written.
Entries == [n : Names, codec : Codecs, whole : BOOLEAN]
OnDisk(n) == \E e \in disk : e.n = n
Part(r, files) == [seg |-> r, files |-> files]
Empty(r) == Part(r, [f \in Frames |-> Null])

Init == /\ rev = 1 /\ ph \in Frames /\ disk = {} /\ ram = {}
        /\ part = Empty(1) /\ net = {} /\ reads = {} /\ shown = Hidden

\* An edit or undo: the stage computes the new keys, forgets its parts and hides the canvas.
Edit == /\ rev' = 3 - rev /\ part' = Empty(rev')
        /\ reads' = {[r EXCEPT !.stale = TRUE] : r \in reads} /\ shown' = Hidden
        /\ UNCHANGED <<ph, disk, ram, net>>
Seek == /\ ph' \in Frames /\ shown' = Hidden /\ UNCHANGED <<rev, disk, ram, part, net, reads>>
\* A capture job pinned to revision r. Atomic: tmp file then rename.
Write(r, f, c) ==
    /\ disk' = (disk \ {e \in disk : e.n = Name(r, f)}) \cup {[n |-> Name(r, f), codec |-> c, whole |-> ~TornNoCheck]}
    /\ UNCHANGED <<rev, ph, ram, part, net, reads, shown>>
Complete(e) == /\ ~e.whole /\ disk' = (disk \ {e}) \cup {[e EXCEPT !.whole = TRUE]}
               /\ UNCHANGED <<rev, ph, ram, part, net, reads, shown>>
Prune(e) == /\ disk' = disk \ {e} /\ UNCHANGED <<rev, ph, ram, part, net, reads, shown>>
\* bake_status, a bake reply or a progress event, computed for revision r and delivered later.
Status(r) == /\ Cardinality(net) < 2
             /\ net' = net \cup {Part(r, [f \in Frames |-> IF OnDisk(Name(r, f)) THEN Name(r, f) ELSE Null])}
             /\ UNCHANGED <<rev, ph, disk, ram, part, reads, shown>>
\* mergeFramePart keeps a known file only for the same segment and address.
Merge(m) == IF part.seg # m.seg THEN m
            ELSE Part(m.seg, [f \in Frames |-> IF m.files[f] # Null THEN m.files[f]
                                               ELSE IF part.files[f] = Name(m.seg, f) THEN part.files[f] ELSE Null])
Deliver(m) == /\ m \in net /\ net' = net \ {m}
              /\ part' = IF NoSegmentFilter \/ m.seg = rev THEN Merge(m) ELSE part
              /\ UNCHANGED <<rev, ph, disk, ram, reads, shown>>
InRam(n) == \E x \in ram : x[1] = n
Wanted == part.files[ph]
StartRead == /\ Wanted # Null /\ ~InRam(Wanted) /\ Cardinality(reads) < 2
             /\ reads' = reads \cup {[n |-> Wanted, stale |-> FALSE]}
             /\ UNCHANGED <<rev, ph, disk, ram, part, net, shown>>
\* What readFrame returns: the checksum rejects a partial file; the magic selects the decoder.
Decode(e) == IF ~e.whole /\ ~TornNoCheck THEN Null
             ELSE IF ~e.whole THEN Garbage
             ELSE IF FormatBlind /\ e.codec = "mup1" THEN Garbage
             ELSE e.n
FinishRead(r) ==
    /\ r \in reads /\ reads' = reads \ {r}
    /\ LET got == IF OnDisk(r.n) THEN Decode(CHOOSE e \in disk : e.n = r.n) ELSE Null
           label == IF LateLabel THEN Wanted ELSE r.n IN
       IF got = Null
       THEN \* failed(): forget the file only while this part still lists it.
            /\ part' = IF ~r.stale /\ part.files[FrameOf(r.n)] = r.n
                       THEN [part EXCEPT !.files[FrameOf(r.n)] = Null] ELSE part
            /\ UNCHANGED ram
       ELSE /\ ram' = IF r.stale \/ label = Null THEN ram ELSE {<<label, got>>}
            /\ UNCHANGED part
    /\ UNCHANGED <<rev, ph, disk, net, shown>>
EvictRam == /\ ram' = {} /\ UNCHANGED <<rev, ph, disk, part, net, reads, shown>>
\* The stage paints the playhead from RAM, otherwise it hides and paints live.
Paint == /\ shown' = IF Wanted # Null /\ InRam(Wanted)
                     THEN [frame |-> ph, pic |-> (CHOOSE x \in ram : x[1] = Wanted)[2]] ELSE Hidden
         /\ UNCHANGED <<rev, ph, disk, ram, part, net, reads>>

Next == \/ Edit \/ Seek \/ StartRead \/ EvictRam \/ Paint
        \/ \E r \in Revs, f \in Frames, c \in Codecs : Write(r, f, c)
        \/ \E e \in disk : Complete(e) \/ Prune(e)
        \/ \E r \in Revs : Status(r)
        \/ \E m \in net : Deliver(m)
        \/ \E r \in reads : FinishRead(r)
Spec == Init /\ [][Next]_vars

TypeOK == /\ disk \subseteq Entries /\ part.seg \in Revs
\* A painted picture is the cold picture of the current revision at that frame.
ShownIsCurrent == shown # Hidden => shown.pic = Name(rev, shown.frame)
\* The play bar marks only frames addressed by the current revision.
CoverageCurrent == \A f \in Frames : part.files[f] # Null => part.files[f] = Name(rev, f)
\* Stronger: a marked frame is still stored somewhere. Pruning makes this transiently false.
CoverageBacked == \A f \in Frames : part.files[f] # Null => (OnDisk(part.files[f]) \/ InRam(part.files[f]))
=============================================================================
