import proc, { spawn } from 'process';
import { axes, type Sources, type MidiEvent } from '../../core/tool-sources.ts';

// Prototype macOS adapter. The host code is fixed. Arguments are validated channel and CC numbers only.
const receiver = String.raw`import Foundation
import CoreMIDI
var client = MIDIClientRef()
var port = MIDIPortRef()
guard MIDIClientCreateWithBlock("MOGA" as CFString, &client, nil) == noErr else { exit(1) }
let allowed = Set(CommandLine.arguments.dropFirst())
let result = MIDIInputPortCreateWithProtocol(client, "MOGA CC" as CFString, ._1_0, &port) { list, _ in
  let base = UnsafeRawPointer(list).advanced(by: MemoryLayout<MIDIEventList>.offset(of: \.packet)!)
  var packet = base.assumingMemoryBound(to: MIDIEventPacket.self)
  for _ in 0..<list.pointee.numPackets {
    let words = UnsafeRawPointer(packet).advanced(by: MemoryLayout<MIDIEventPacket>.offset(of: \.words)!).assumingMemoryBound(to: UInt32.self)
    var i = 0
    while i < Int(packet.pointee.wordCount) {
      let word = words[i]
      if word >> 28 == 2 && (word >> 20) & 15 == 11 {
        let channel = ((word >> 16) & 15) + 1
        let cc = (word >> 8) & 127
        let value = word & 127
        guard allowed.contains("\(channel):\(cc)") else { i += 1; continue }
        print(channel, cc, value)
        fflush(stdout)
      }
      i += [1,1,1,2,2,4,1,1,2,2,2,3,3,4,4,4][Int(word >> 28)]
    }
    packet = UnsafePointer(MIDIEventPacketNext(packet))
  }
}
guard result == noErr else { exit(1) }
let count = MIDIGetNumberOfSources()
var connected = false
for i in 0..<count {
  if MIDIPortConnectSource(port, MIDIGetSource(i), nil) == noErr { connected = true }
}
guard connected else { exit(2) }
print("ready")
fflush(stdout)
RunLoop.main.run()`;

export function listen(s: Sources | Sources[], ready: () => void, receive: (event: MidiEvent) => void, failed: () => void) {
  let closed = false;
  const filter = (Array.isArray(s) ? s : [s]).flatMap((source) =>
    axes.flatMap((a) => {
      const v = source[a];
      return typeof v === 'object' && v.type === 'midi' ? [v.channel + ':' + v.cc] : [];
    }),
  );
  if (!filter.length) throw Error('Choose a CC number');
  if (typeof navigator !== 'undefined' && navigator.requestMIDIAccess) {
    const ports: MIDIInput[] = [];
    const read = (ev: MIDIMessageEvent) => {
      const data = ev.data;
      if (closed || !data || data.length !== 3 || (data[0]! & 240) !== 176) return;
      const channel = (data[0]! & 15) + 1,
        cc = data[1]!;
      if (filter.includes(channel + ':' + cc)) receive({ ms: 0, channel, cc, value: data[2]! });
    };
    void navigator
      .requestMIDIAccess({ sysex: false })
      .then((m) => {
        if (closed) return;
        m.inputs.forEach((p) => {
          if (p.state === 'connected') {
            ports.push(p);
            p.addEventListener('midimessage', read);
          }
        });
        if (ports.length) ready();
        else failed();
      })
      .catch(() => {
        if (!closed) failed();
      });
    return () => {
      closed = true;
      for (const port of ports) port.removeEventListener('midimessage', read);
    };
  }
  if (proc.platform !== 'macos') throw Error('MIDI unavailable');
  const child = spawn('/usr/bin/swift', ['-e', receiver, ...filter], { lines: true });
  child
    .on('stdout', (text) => {
      if (closed) return;
      const line = text.trim();
      if (line === 'ready') return ready();
      const [channel, cc, value] = line.split(' ').map(Number);
      if (channel && cc !== undefined && value !== undefined && filter.includes(channel + ':' + cc)) receive({ channel, cc, value, ms: 0 });
    })
    .on('exit', () => {
      if (!closed) {
        closed = true;
        failed();
      }
    });
  return () => {
    if (!closed) {
      closed = true;
      child.kill();
    }
  };
}
