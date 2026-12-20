// Each regression changes one step of the New Composition dialog or its writer.
import { check } from '../tlc.mjs';

check(import.meta.dirname, 'NewComposition', {
  NewComposition: 'pass',
  Before: 'Persisted violated',
  StaleChoice: 'DefaultLayers violated',
  NoTrack: 'UsableTracks violated',
});
