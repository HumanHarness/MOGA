import assert from 'node:assert/strict';
import test from 'node:test';
import { missing, renamedTab, renamedTo, showsAny } from '../studio/features/tabs-gone.ts';
import { tsxTabTitle } from '../studio/features/tsx-tab-title.ts';

const path = (name: string) => `compositions/${name}.tsx`;
const actions = ['create', 'select', 'pin', 'unpin', 'close', 'reopen', 'component', 'rename', 'untitle', 'retitle', 'delete'] as const;
type Item = { kind: 'tsx'; name: string };
const component: Item = { kind: 'tsx', name: 'components/main.tsx' };

for (const seed of [811, 812, 813, 814])
  test(`TSX tabs, pins and component names, seed ${seed}`, () => {
    let state = seed;
    let name = '',
      title = '';
    let tab: Item | undefined, pin: Item | undefined;
    let selected: 'composition' | 'component' | 'none' = 'none';
    // The oracle tracks membership independently of file names and history.
    let opened = false,
      pinned = false;
    const seen = new Set<string>();
    for (let i = 0; i < 2000; i++) {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      const action = name ? actions[state % actions.length]! : 'create';
      const before = name;
      switch (action) {
        case 'create':
          if (name) continue;
          name = 'main';
          title = '主合成';
          opened = true;
          selected = 'composition';
          tab = { kind: 'tsx', name: path(name) };
          break;
        case 'select':
          if (!opened) continue;
          selected = 'composition';
          break;
        case 'pin':
          if (selected !== 'composition') continue;
          pin = tab;
          pinned = true;
          break;
        case 'unpin':
          if (!pinned) continue;
          pin = undefined;
          pinned = false;
          break;
        case 'close':
          if (!opened) continue;
          tab = undefined;
          opened = false;
          if (selected === 'composition') selected = 'none';
          break;
        case 'reopen':
          if (!pinned || opened) continue;
          tab = pin;
          opened = true;
          selected = 'composition';
          break;
        case 'component':
          selected = 'component';
          break;
        case 'rename':
          name = name === 'main' ? 'intro' : 'main';
          break;
        case 'untitle':
          title = '  ';
          break;
        case 'retitle':
          title = '片头';
          break;
        case 'delete':
          name = '';
          opened = pinned = false;
          if (selected === 'composition') selected = 'none';
          break;
      }
      seen.add(action);
      const has = { compositions: name ? [{ name, title }] : [], assets: [] };
      const items = [component, ...(tab ? [tab] : []), ...(pin ? [pin] : [])];
      const gone = missing(items, has);
      assert.ok(!showsAny(component, gone));
      for (const g of gone) {
        const changes = [{ path: path(before), before: 'a', after: null }, ...(name ? [{ path: path(name), before: null, after: 'b' }] : [])];
        const to = renamedTo(g, [{ op: action, changes }], has);
        const follow = (item: Item | undefined) => (item && showsAny(item, [g]) ? (to ? renamedTab(item, g.kind, g.name, to) : undefined) : item);
        tab = follow(tab);
        pin = follow(pin);
        assert.equal(follow(component), component);
      }
      assert.equal(tab?.name, opened ? path(name) : undefined, `step ${i} ${action}`);
      assert.equal(pin?.name, pinned ? path(name) : undefined, `step ${i} ${action}`);
      assert.equal(tsxTabTitle(component.name, has.compositions), 'main');
      for (const item of [tab, pin]) if (item) assert.equal(tsxTabTitle(item.name, has.compositions), title.trim() || name);
    }
    assert.deepEqual(seen, new Set(actions));
  });
