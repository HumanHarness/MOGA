# Device memory

Run TLC 1.7.4 from this directory with one worker.

```sh
java -Xmx128m -cp "$TLA2TOOLS" tlc2.TLC -workers 1 -config Check.cfg DeviceMemory
java -Xmx128m -cp "$TLA2TOOLS" tlc2.TLC -workers 1 -config Race.cfg DeviceMemory
```

Check explores a cap of zero to three units, a one-unit window reserve, one engine and one competing MCP server.
The engine reads a snapshot before publishing. ReserveOnce checks that the pool subtracts the larger of the
reserve and the window holding. Borrowed bounds the engine by its snapshot. These properties allow a cap reduction
while charges are outstanding.

Race intentionally fails NoOverlap at a fixed cap of two and a window holding of one. The engine reads one free
unit, the MCP server takes it, then the engine publishes one. This models separate reads and writes, without
requiring a stale cache or a cap change. The ledger cannot guarantee a hard device limit during admission.
The model omits shedding, expiry, forced first pages and the now reserve. It makes no claim about recovery time.
