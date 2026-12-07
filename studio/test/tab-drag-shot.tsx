// A test-only entry: the app, plus keys that hold a preview tab's drag mid-way, so the web target (which cannot hold a
// drag) can take pictures of where it goes in. tab-order.test.tsx drives the real drags.
//   F9   the last tab over the first one's top half: it would go in first
//   F10  the first tab over the last one's bottom half: it would go in last
//   F6   picks up the last tab where it is; F8 moves it 20 points up; F7 lets it go there (frames of a recording)
import { keymap } from 'nsh';
import { dragAt, draggingTab, dropAt } from '../panels';
import { tabs } from '../store';
import { spots, type Point } from '../ui/spot';
import '../App';

const at = (x: number, y: number): Point => ({ pageX: x, pageY: y, locationX: 0, locationY: 0, modifiers: { shift: false, platform: false } });
const id = (i: number) => {
  const t = tabs()[i < 0 ? tabs().length + i : i];
  return t ? `tab-${t.kind}-${t.name}` : '';
};
let held: { id: string; x: number; y: number } | null = null;
async function hold(from: string, over?: string, side: 'top' | 'bottom' = 'top') {
  const s = spots();
  const a = s.get(from);
  const b = over ? s.get(over) : a;
  if (!a?.drag || !b) return;
  const [m, n] = await Promise.all([a.ref.measure(), b.ref.measure()]);
  if (!m || !n) return;
  const x = m.pagePosition.x + m.bounds.size.width / 2;
  a.drag.grant(at(x, m.pagePosition.y + m.bounds.size.height / 2));
  const y = !over ? m.pagePosition.y + m.bounds.size.height / 2 : side === 'top' ? n.pagePosition.y + 8 : n.pagePosition.y + n.bounds.size.height - 8;
  a.drag.move(at(x, y));
  held = { id: from, x, y };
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

keymap.bind(
  {
    f6: () => void hold(id(-1)),
    f7: letGo,
    f8: () => step(-20),
    f9: () => void hold(id(-1), id(0), 'top'),
    f10: () => void hold(id(0), id(-1), 'bottom'),
    escape: () => {
      held = null;
      draggingTab.set(null);
      dropAt.set(null);
      dragAt.set(null);
    },
  },
  { when: 'always' },
);
