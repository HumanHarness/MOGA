import { check } from '../tlc.mjs';

check(import.meta.dirname, 'Noise', { Noise: 'pass' }, [{ module: 'Normalise', expect: { Normalise: 'pass' } }]);
