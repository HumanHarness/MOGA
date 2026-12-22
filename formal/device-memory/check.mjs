import { check } from '../tlc.mjs';

check(import.meta.dirname, 'DeviceMemory', { Check: 'pass', Race: ['NoOverlap'], Admission: 'pass' }, [
  { module: 'Shared', expect: { Shared: 'pass' } },
  { module: 'Pages', expect: { Pages: 'pass', PerCall: ['OneEmergency'] } },
  { module: 'Window', expect: { Window: 'pass', Unheard: ['temporal'], Early: ['Within'] } },
]);
