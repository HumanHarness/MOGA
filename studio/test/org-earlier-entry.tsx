// A test-only entry: the app, plus keys that have the stand-in payment provider act (test/hub-pay-serve.ts, its control
// on 8791; only an app's engine has a network, not the test's). See STEPS; the answer goes into
// storage as `test.waffo`, counted, for org-earlier.test.tsx to read.
import { keymap, Storage } from 'nsh';
import '../App';

const STEPS = { f2: 'up', f3: 'down', f4: 'over', f6: 'lost', f7: 'paid', f8: 'recover', f9: 'again', f10: 'held', f11: 'opened' };
let n = 0;
const act = (step: string) =>
  void fetch(`http://127.0.0.1:8791/${step}`, { method: 'POST' })
    .then((r) => r.json())
    .then((r) => Storage.setItem('test.waffo', JSON.stringify({ n: ++n, ...r })));
keymap.bind(Object.fromEntries(Object.entries(STEPS).map(([key, step]) => [key, () => act(step)])), { when: 'always' });
