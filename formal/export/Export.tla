------------------------------ MODULE Export ------------------------------
(***************************************************************************)
(* An export that reads its frames back to memory and hands them to an    *)
(* encoder, and encodes the film's sound to be put beside the picture.     *)
(*                                                                         *)
(* The promises:                                                           *)
(*  1. The encoder is handed every frame once, in order, though the GPU    *)
(*     finishes the copies back in any order (InOrder, AllFrames).         *)
(*  2. A film is delivered only with every frame and all of its sound      *)
(*     (Whole), whichever of the two programs that write the sound dies,   *)
(*     and whenever it does; and it is delivered when neither did          *)
(*     (Delivered).                                                        *)
(*                                                                         *)
(* The sound is mixed by one program and encoded by another, which reads   *)
(* it from a pipe as it is mixed. A mixer that dies closes the pipe, and   *)
(* that is all its reader sees: the same as the sound's end. The reader    *)
(* then finishes well, with half of the sound.                             *)
(*                                                                         *)
(* Code: engine/src/encode/readback.rs (Readback::push, pop: SLOTS copies *)
(* in flight, the oldest waited for and handed over), ops/run-beside.ts    *)
(* pipeBeside, ops/sound-mix.ts encodeFilmSound.                           *)
(***************************************************************************)
EXTENDS Naturals, Sequences

CONSTANTS
    Frames,     \* frames in the film
    Slots,      \* copies in flight (readback.rs SLOTS)
    Samples,    \* stretches of sound in the mix, which is as long as the film
    Pipe,       \* stretches the pipe holds
    Newest,     \* TRUE: pop hands over the newest copy, not the oldest
    Checks      \* the programs whose end is looked at before the film is delivered: {"mixer", "ffmpeg"} is the code

VARIABLES
    pushed,     \* frames pushed
    flight,     \* the copies in flight, oldest first: <<frame, back from the GPU>>
    handed,     \* the frames the encoder was handed, in order
    mixer,      \* "waits" for the picture, "runs", then "well" or "badly", how it ended
    ffmpeg,     \* the same
    mixed,      \* stretches the mixer wrote to the pipe
    read,       \* stretches ffmpeg read from it
    film        \* "none", then "delivered" or "refused"

vars == <<pushed, flight, handed, mixer, ffmpeg, mixed, read, film>>
picture == <<pushed, flight, handed>>
sound == <<mixer, ffmpeg, mixed, read, film>>

Ended(p) == p \in {"well", "badly"}

Init ==
    /\ pushed = 0
    /\ flight = <<>>
    /\ handed = <<>>
    /\ mixer = "waits"
    /\ ffmpeg = "waits"
    /\ mixed = 0
    /\ read = 0
    /\ film = "none"

\* the oldest (or, wrongly, the newest) copy is waited for and handed to the encoder
Pop ==
    /\ flight # <<>>
    /\ LET k == IF Newest THEN Len(flight) ELSE 1
       IN /\ flight[k][2]
          /\ handed' = Append(handed, flight[k][1])
          /\ flight' = [j \in 1..Len(flight) - 1 |-> IF j < k THEN flight[j] ELSE flight[j + 1]]
    /\ UNCHANGED <<pushed, sound>>

\* a frame is drawn and its copy back queued; with every slot in flight the oldest is popped first
Push ==
    /\ pushed < Frames
    /\ Len(flight) < Slots
    /\ flight' = Append(flight, <<pushed, FALSE>>)
    /\ pushed' = pushed + 1
    /\ UNCHANGED <<handed, sound>>

\* the GPU finishes a copy, any of those in flight
Back ==
    /\ \E j \in 1..Len(flight) :
        /\ ~flight[j][2]
        /\ flight' = [flight EXCEPT ![j][2] = TRUE]
    /\ UNCHANGED <<pushed, handed, sound>>

\* the picture is whole: the two programs start
Start ==
    /\ pushed = Frames /\ flight = <<>> /\ mixer = "waits"
    /\ mixer' = "runs" /\ ffmpeg' = "runs"
    /\ UNCHANGED <<picture, mixed, read, film>>

Mix ==
    /\ mixer = "runs"
    /\ IF mixed = Samples
       THEN mixer' = "well" /\ UNCHANGED mixed
       ELSE ffmpeg = "runs" /\ mixed - read < Pipe /\ mixed' = mixed + 1 /\ UNCHANGED mixer
    /\ UNCHANGED <<picture, ffmpeg, read, film>>

\* an empty pipe whose writer is gone is the sound's end to ffmpeg, however the writer went
Read ==
    /\ ffmpeg = "runs"
    /\ \/ read < mixed /\ read' = read + 1 /\ UNCHANGED ffmpeg
       \/ read = mixed /\ Ended(mixer) /\ ffmpeg' = "well" /\ UNCHANGED read
    /\ UNCHANGED <<picture, mixer, mixed, film>>

\* either dies at any moment: a sound's file gone, a full disk, killed
Die ==
    /\ \/ mixer = "runs" /\ mixer' = "badly" /\ UNCHANGED ffmpeg
       \/ ffmpeg = "runs" /\ ffmpeg' = "badly" /\ UNCHANGED mixer
    /\ UNCHANGED <<picture, mixed, read, film>>

\* when one ends badly the other, still running, is killed
Kill ==
    /\ \/ mixer = "badly" /\ ffmpeg = "runs" /\ ffmpeg' = "badly" /\ UNCHANGED mixer
       \/ ffmpeg = "badly" /\ mixer = "runs" /\ mixer' = "badly" /\ UNCHANGED ffmpeg
    /\ UNCHANGED <<picture, mixed, read, film>>

Deliver ==
    /\ film = "none" /\ Ended(mixer) /\ Ended(ffmpeg)
    /\ film' = IF ("mixer" \in Checks => mixer = "well") /\ ("ffmpeg" \in Checks => ffmpeg = "well") THEN "delivered" ELSE "refused"
    /\ UNCHANGED <<picture, mixer, ffmpeg, mixed, read>>

Next == Push \/ Back \/ Pop \/ Start \/ Mix \/ Read \/ Die \/ Kill \/ Deliver

Spec == Init /\ [][Next]_vars /\ WF_vars(Push \/ Back \/ Pop \/ Start \/ Mix \/ Read \/ Kill \/ Deliver)

InOrder == \A i \in 1..Len(handed) : handed[i] = i - 1

AllFrames == mixer # "waits" => Len(handed) = Frames

Whole == film = "delivered" => read = Samples /\ ffmpeg = "well"

Delivered == film = "refused" => mixer = "badly" \/ ffmpeg = "badly"

\* neither waits on the other for ever
Ends == <>(film # "none")
=============================================================================
