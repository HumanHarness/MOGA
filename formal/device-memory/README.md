# Device memory

Run TLC 1.7.4 from this directory with one worker.

```sh
java -Xmx128m -cp "$TLA2TOOLS" tlc2.TLC -workers 1 -config Check.cfg DeviceMemory
java -Xmx128m -cp "$TLA2TOOLS" tlc2.TLC -workers 1 -config Race.cfg DeviceMemory
java -Xmx128m -cp "$TLA2TOOLS" tlc2.TLC -workers 1 -config Admission.cfg DeviceMemory
```

Check explores a cap of zero to three units, a one-unit window reserve, one engine and one competing MCP server.
The engine reads a snapshot before publishing. ReserveOnce checks that the pool subtracts the larger of the
reserve and the window holding. Borrowed bounds the engine by its snapshot. These properties allow a cap reduction
while charges are outstanding.

Race intentionally fails NoOverlap at a fixed cap of two and a window holding of one. The engine reads one free
unit, the MCP server takes it, then the engine publishes one. This models separate reads and writes, without
requiring a stale cache or a cap change. The ledger cannot guarantee a hard device limit during admission.
The model omits shedding, expiry, forced first pages and the now reserve. It makes no claim about recovery time.

Admission uses the same two slots as two cooperating Node borrowers competing for one free unit. Each reads,
publishes a claim, then grants only if the other slot has no visible claim or grant. Either can withdraw at any
step. SingleGrant checks safety, without promising progress on simultaneous refusals. The four states in Race
still apply to asynchronous reports. An engine charge records memory already held and has no admission step.
The real-process test in `test/memory-borrow.test.ts` pauses after directory reads and after claim publication.

CI tracks ops/memory-ledger.ts, ops/memory-lease.ts, ops/ffmpeg.ts and ops/proxy-jobs.ts.

Shared models the same last unit as Race after the window reserve. The engine and Node
publish before validating, keep the exact claim during a grant, lower their allowance
before unlinking, and leave a marker on crash. Losing contact never withdraws a live
owner's marker. Both contenders may fail and retry. NoOverlap checks safety even if a
validated borrower pauses before spending. Progress requires eventual reconnection,
a quiet peer and weak fairness for scans, retries, cleanup and release. This is not a
starvation bound under permanent contention. The model treats a successful scan as
one observation. The tests separately replace a claim between directory reads and
check a native child against a Node process in both orders. The unit represents
admission only. Forced work and the RSS of a process are outside this invariant.

A scan that finds the directory changed is taken again before it counts. In Shared that is a stutter: the claim stays
published in phase 1, and only a settled observation moves it on. An observation that never settles is phase 0.

Pages models two videos and a still that want the emergency page when ordinary room is spent. Each video also needs
the one FFmpeg place past the pool. Each has one retry. A failed attempt relinquishes its encoder reservation before
waiting. A drawn video gives its pages back and keeps the encoder's reservation until its sound is written.
Check OneEmergency, OneEncoder, NoWaitHolding and eventual cleanup under fair steps, including crash
and cancellation. PerCall admits multiple emergency pages and must fail OneEmergency.
Termination includes explicit refusal. This does not prove starvation freedom or RSS bounds.

Window models the preview's frame cache beside three jobs of one unit, in units past the share every pool keeps for
the window. The cache takes the whole pool while nobody waits. A refused job asks, the window then leaves one unit
free and keeps it so a while after the last request. Frames that go stay with the GPU until it has finished, and only
then is the grant returned; no step waits for a draw. One waiting process may die. Within checks that the grants fit
the pool and that the GPU holds no more than is granted. Served checks that every job is served and the cache then
fills the whole pool, under weak fairness, and strong fairness for a job's tries. Unheard removes the request and must
fail Served. Early returns a grant without waiting for the GPU and must fail Within. The code does not observe that
the GPU has finished: it waits one or two reads of the account (100 ms each) and takes that for it.

Waiting models who gets the room that comes free. A borrowing that was refused is tried again and keeps its place in a
queue across the device's processes; what comes after it, or is for less pressing work, leaves it its room. A render's
first page waits beside short runs that come again and again, a job that holds memory and needs more, work for later,
and one larger than the whole budget; any process may die, and its place then stays until another takes it away. Served
checks that whoever waits is served or its process has died, AskedFirst that work for later takes nothing a person's
job waits for, Within the budget; a claim is one step here, since Shared checks that. NoQueue is the account before the
queue: the page waits for ever. DeadWaits, HugeHolds, LaterFirst and NoPlace each turn one more rule off and must fail.
Without the place past the pool, a job that holds memory and waits for more stands behind one that waits for that
memory. The code gives up a wait after some seconds, which the model leaves out.
