import { check } from '../tlc.mjs';

// core/home-link.ts and studio/features/market.tsx restore the current item after a history change.
check(import.meta.dirname, 'Home', { Home: 'pass' });
