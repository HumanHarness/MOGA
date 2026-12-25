// A moment of a film in words, and the unit the preview's clock counts in. store.ts exports these too.
import { signal, Storage } from 'nsh';

export const fmt = (t: number, fps = 30) => `${t.toFixed(2)} s · f${Math.round(t * fps)}`;
/** A time as a timestamp: m:ss.cc (0:04.97, or -0:00.50 before an element's start). */
export const stamp = (t: number) => {
  const cs = Math.round(t * 100);
  const neg = cs < 0;
  const a = Math.abs(cs);
  const m = Math.floor(a / 6000);
  return `${neg ? '-' : ''}${m}:${String(Math.floor((a % 6000) / 100)).padStart(2, '0')}.${String(a % 100).padStart(2, '0')}`;
};
/** How the preview's clock counts: a timestamp, or frames. Remembered. */
export const timeUnit = signal<'time' | 'frame'>('time');
void Storage.getItem('moga.timeUnit').then((v) => (v === 'frame' || v === 'time') && timeUnit.set(v));
export const setTimeUnit = (u: 'time' | 'frame') => {
  timeUnit.set(u);
  void Storage.setItem('moga.timeUnit', u);
};
