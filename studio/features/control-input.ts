import { signal } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { op } from '../api';
import { here } from '../scope';
import { listen } from './control-midi';
import { axes, allows, hasMidi, timed, midiPoint, manualPoint, type Manual, type Sources } from '../../core/tool-sources.ts';
import type { PadTarget, Sample } from '../../core/tool-panel.ts';

export function sourceLabel(s: Sources) {
  return axes
    .flatMap((axis) => {
      const v = s[axis];
      if (!v) return [];
      const name =
        typeof v === 'string'
          ? v === 'wasd'
            ? 'WASD'
            : v === 'mouse'
              ? tr('toolpad.mouse')
              : tr('toolpad.trackpad')
          : v.type === 'audio'
            ? v.element + ' · RMS'
            : v.type === 'beat'
              ? v.bpm + ' BPM'
              : 'MIDI ' + v.channel + ' · CC ' + v.cc;
      return [(s.y ? axis.toUpperCase() + ' ' : '') + name];
    })
    .join('  ·  ');
}

type Pick = { path?: string; at: PadTarget; element: string };
export function controlInput(read: () => Pick | null, pos: () => Sample, adjust: (p: Sample) => void, fail: () => void) {
  const w = here(),
    sources = () => read()?.at.sources;
  const loading = signal(false),
    midi = signal<'off' | 'opening' | 'ready'>('off');
  let close: (() => void) | undefined, request: AbortController | undefined;
  function disconnect() {
    close?.();
    close = undefined;
    midi.set('off');
  }
  function cancel() {
    disconnect();
    request?.abort();
    request = undefined;
    loading.set(false);
  }
  function connect() {
    if (close) return disconnect();
    const s = sources();
    if (!s || !hasMidi(s)) return;
    midi.set('opening');
    try {
      close = listen(
        s,
        () => w.run(() => midi.set('ready')),
        (event) =>
          w.run(() => {
            const prev = pos(),
              p = midiPoint(s, prev, event);
            if (p !== prev) adjust(p);
          }),
        () => w.run(fail),
      );
    } catch {
      fail();
    }
  }
  const manual = (kind: Manual, p: Sample) => {
    const s = sources();
    if (!loading() && allows(s, kind)) adjust(manualPoint(s, kind, pos(), p));
  };
  function prepare(current: Pick, run: (path: Sample[]) => void) {
    if (!timed(current.at.sources)) return run([]);
    if (loading()) return;
    const controller = new AbortController();
    request = controller;
    loading.set(true);
    void op<{ before: string; points: Sample[] }>(
      'tool_gesture_target',
      { path: current.path, element: current.element, inline: true, control: current.at.controlIndex, sample: true },
      w,
      controller.signal,
    )
      .then((data) =>
        w.run(() => {
          if (request !== controller) return;
          loading.set(false);
          request = undefined;
          if (!data.points?.length || data.before !== current.at.before || read()?.at.before !== data.before) return fail();
          run(data.points);
        }),
      )
      .catch(() =>
        w.run(() => {
          if (request === controller) fail();
        }),
      );
  }
  return {
    sources,
    loading,
    midi,
    connect,
    cancel,
    manual,
    prepare,
    accepts: (kind: Manual) => allows(sources(), kind),
    clock: () => timed(sources()),
    needsMidi: () => hasMidi(sources()),
  };
}
