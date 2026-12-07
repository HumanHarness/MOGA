// A test-only entry: the app, plus keys that hold a rail switch's drag partway, so the web target (which cannot hold a
// drag) can take pictures of where it goes in. rail-order.test.tsx drives the real drags.
//   F6   picks up the rail's last switch where it is; F8 carries it 24 points up; F7 lets it go there
import { keymap } from 'nsh';
import { railPanels } from '../panels';
import { spots, type Point } from '../ui/spot';
import '../App';

const at = (x: number, y: number): Point => ({ pageX: x, pageY: y, locationX: 0, locationY: 0, modifiers: { shift: false, platform: false } });
let held: { id: string; x: number; y: number } | null = null;
async function hold() {
  const last = railPanels().at(-1);
  const s = last && spots().get(`rail-${last.id}`);
  if (!last || !s?.drag) return;
  const m = await s.ref.measure();
  if (!m) return;
  const x = m.pagePosition.x + m.bounds.size.width / 2;
  const y = m.pagePosition.y + m.bounds.size.height / 2;
  s.drag.grant(at(x, y));
  s.drag.move(at(x, y));
  held = { id: `rail-${last.id}`, x, y };
}
const step = (dy: number) => {
  if (!held) return;
  held.y += dy;
  spots().get(held.id)?.drag?.move(at(held.x, held.y));
};
const letGo = () => {
  if (held) spots().get(held.id)?.drag?.release(at(held.x, held.y));
  held = null;
};

keymap.bind({ f6: () => void hold(), f7: letGo, f8: () => step(-24) }, { when: 'always' });
