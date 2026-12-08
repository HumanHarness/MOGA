// The listening volume in the stage (runtime/sound.ts): every sound the stage plays goes out through one gain the app
// sets (host.ts "volume"), at once for sounds already playing; each sound's own level stays as the document has it
// (a render mixes those, never the listening volume).
// Web Audio is played by a stand-in that records what is connected to what.
import test from 'node:test';
import assert from 'node:assert/strict';

type Node = {
  kind: string;
  to: Node[];
  gain?: { value: number; target?: number; setValueAtTime(): void; linearRampToValueAtTime(): void; setTargetAtTime(v: number): void };
};
const made: Node[] = [];
const node = (kind: string): Node => {
  const n: Node = { kind, to: [] };
  made.push(n);
  return n;
};
class FakeContext {
  state = 'running';
  currentTime = 0;
  sampleRate = 48000;
  outputLatency = 0;
  baseLatency = 0;
  destination = node('destination');
  async resume() {}
  async decodeAudioData() {
    return { duration: 10 };
  }
  createGain() {
    const n = node('gain');
    n.gain = {
      value: 1,
      setValueAtTime() {},
      linearRampToValueAtTime() {},
      setTargetAtTime(v: number) {
        n.gain!.target = v;
      },
    };
    (n as unknown as { context: FakeContext }).context = this;
    (n as unknown as { connect: (to: Node) => Node }).connect = (to: Node) => (n.to.push(to), to);
    return n;
  }
  createBufferSource() {
    const n = node('source');
    Object.assign(n, { connect: (to: Node) => (n.to.push(to), to), start() {}, stop() {} });
    return n;
  }
}
Object.assign(globalThis, {
  AudioContext: FakeContext,
  fetch: async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(8) }),
});

const { Sounds, hear, setVolume, voices } = await import('../runtime/sound.ts');

/** The nodes a source's sound passes through on its way to the speakers. */
const path = (from: Node): Node[] => (from.to[0] ? [from.to[0], ...path(from.to[0])] : []);

test('every sound goes out through the listening volume, which mutes and turns down at once', async () => {
  setVolume(0.4);
  const sounds = new Sounds((s) => `/media/${s}`);
  await sounds.start(
    [
      { src: 'music.mp3', at: 0, volume: 0.8 },
      { src: 'voice.mp3', at: 1 },
    ],
    0,
  );
  const sources = made.filter((n) => n.kind === 'source');
  assert.equal(sources.length, 2);
  const outs = sources.map((s) => path(s).at(-2)!);
  // the same last gain for both, set to the level before they started, straight into the speakers
  assert.equal(outs[0], outs[1]);
  assert.equal(outs[0]!.gain!.value, 0.4);
  assert.equal(path(sources[0]!).at(-1)!.kind, 'destination');
  // muting reaches the sounds already playing; turning up again too
  setVolume(0);
  assert.equal(outs[0]!.gain!.target, 0);
  setVolume(1);
  assert.equal(outs[0]!.gain!.target, 1);
  // up to 150%, louder than the film; past that it is held there
  setVolume(1.5);
  assert.equal(outs[0]!.gain!.target, 1.5);
  setVolume(3);
  assert.equal(outs[0]!.gain!.target, 1.5);
  sounds.stop();
});

test('each sound keeps its own level: the listening volume is only on the way out', () => {
  setVolume(0.2);
  const v = voices([{ src: 'music.mp3', at: 0, volume: 0.8 }], 0, (s) => s);
  assert.deepEqual(v[0]!.fade, [[0, 0.8]]);
  setVolume(1);
});

test("a reference video's own sound is heard at the listening volume: muted at 0, at most as recorded above 1", () => {
  setVolume(0.6);
  const el = { muted: true, volume: 1 } as HTMLMediaElement;
  const stop = hear(el);
  assert.equal(el.muted, false, 'it is no longer muted');
  assert.equal(el.volume, 0.6);
  setVolume(0);
  assert.equal(el.muted, true);
  setVolume(1.5);
  assert.equal(el.muted, false);
  assert.equal(el.volume, 1, 'a media element plays at most as recorded');
  // once let go (another tab), it no longer follows
  stop();
  setVolume(0.3);
  assert.equal(el.volume, 1);
  setVolume(1);
});
