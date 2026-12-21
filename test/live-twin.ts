// A persistent copy, with the parent controlling delivery of each room message.
import fs from 'node:fs';
import path from 'node:path';
import { LiveSync, type Socket } from '../ops/live-copy.ts';
import { SyncBusy } from '../ops/live-owner.ts';
import { exclusiveAfter } from '../ops/history.ts';
import { F } from './live-room.ts';

const dir = process.argv[2]!;
const record = path.join(dir, 'record');
const tell = (m: unknown) => process.send!(m);
let sync: LiveSync | undefined;
const socket: Socket = { onopen: null, onclose: null, onmessage: null, onerror: null, close() {}, send: (text) => tell(JSON.parse(text)) };
try {
  sync = new LiveSync(dir, 'room-test', {
    token: () => 'good',
    copy: JSON.parse(fs.readFileSync(record, 'utf8')),
    keep: async (c) => fs.writeFileSync(record, JSON.stringify(c)),
    lock: (fn) => exclusiveAfter(dir, fn),
    connect: () => {
      setImmediate(() => socket.onopen?.());
      return socket;
    },
    gather: 0,
  }).start();
} catch (e) {
  if (!(e instanceof SyncBusy)) throw e;
  tell({ t: 'busy' });
}
process.on('message', async (m: { t: string; key?: string }) => {
  if (m.t === 'cut') socket.onclose?.();
  else if (m.t === 'edit') {
    await exclusiveAfter(dir, () => {
      const file = path.join(dir, F);
      const v = JSON.parse(fs.readFileSync(file, 'utf8'));
      v.meta[m.key!] = 1;
      fs.writeFileSync(file, JSON.stringify(v));
      sync?.noteWrite(file);
    });
    if (!sync) tell({ t: 'edited' });
  } else {
    socket.onmessage?.({ data: JSON.stringify(m) });
    await sync!.idle();
    tell({ t: 'heard' });
  }
});
