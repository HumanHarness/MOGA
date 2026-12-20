import { test } from 'node:test';
import assert from 'node:assert/strict';
import { backMarket, homeHref, marketFilters, marketRequests, readHome, routedItem, visitHome, type HomeRoute } from '../core/home-link.ts';

const root = 'https://app.trymoga.app/';
const list = { filter: 'video' } as const;
const pack = { ...list, pack: '@moga/footage' };
const item = { ...pack, item: { kind: 'media', name: '摄影/海 + 50%?#&=a.mp4' } };

function browser(href = root) {
  const entries = [{ href, state: { other: 7 } }];
  let index = 0;
  return {
    get location() {
      return entries[index]!;
    },
    history: {
      get state() {
        return entries[index]!.state;
      },
      pushState(state: { other: number }, _: string, url?: string | URL | null) {
        entries.splice(++index, Infinity, { state, href: String(url) });
      },
      replaceState(state: { other: number }, _: string, url?: string | URL | null) {
        entries[index] = { state, href: String(url) };
      },
      back() {
        if (index) index--;
      },
      forward() {
        if (index + 1 < entries.length) index++;
      },
    },
  };
}

test('Home addresses survive reload and keep unrelated query keys and fragments', () => {
  for (const route of ['home', 'recent', 'cloud', 'renders', 'elsewhere', ...marketFilters.map((filter) => ({ filter })), pack, item] as const) {
    const href = homeHref(root + '?lang=zh#keep', route);
    assert.deepEqual(readHome(href), route);
    assert.equal(new URL(href).searchParams.get('lang'), 'zh');
    assert.equal(new URL(href).hash, '#keep');
  }
  for (const path of ['s/token', '?project=pj', '?local=p', '?open=x', '?code=a&state=b', '?error=denied', 'oauth/callback']) {
    const page = browser(root + path);
    visitHome(page, item);
    assert.equal(page.location.href, root + path);
  }
  assert.deepEqual(readHome(root + '?market=bad&pack=..%2Fsecret'), { filter: 'all' });
  assert.deepEqual(readHome(homeHref(root, pack) + '&itemKind=media&itemName=%ff'), pack);
});

test('match the exact package, kind and filename, including its extension', () => {
  const card = { name: pack.pack, items: [{ ...item.item, kind: 'skill' }, item.item] };
  assert.equal(routedItem(item, card), item.item);
  assert.equal(routedItem(item, { ...card, name: '@other/footage' }), undefined);
  assert.equal(routedItem(item, { ...card, items: card.items.slice(0, 1) }), undefined);
  assert.equal(routedItem({ ...item, item: { kind: 'media', name: 'missing' } }, card), undefined);
});

test('detail Back uses the entry it came from, with parents for a fresh link', () => {
  for (const from of [list, pack]) {
    const page = browser();
    visitHome(page, from);
    visitHome(page, item);
    backMarket(page);
    assert.deepEqual(readHome(page.location.href), from);
    page.history.forward();
    assert.deepEqual(readHome(page.location.href), item);
  }
  const page = browser(homeHref(root, item));
  backMarket(page);
  assert.deepEqual(readHome(page.location.href), pack);
  backMarket(page);
  assert.deepEqual(readHome(page.location.href), list);
});

test('late success and failure cannot replace a newer visit, even on a return to the same item', async () => {
  const next = marketRequests();
  const shown: string[] = [];
  const load = (result: Promise<string>) => {
    const active = next();
    return result.then(
      (value) => {
        if (active()) shown.push(value);
      },
      () => {
        if (active()) shown.push('missing');
      },
    );
  };
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const previous = [load(gate.then(() => 'old A')), load(gate.then(() => Promise.reject()))];
  await load(Promise.resolve('new A'));
  release();
  await Promise.all(previous);
  const last = load(Promise.resolve('closed'));
  next();
  await last;
  assert.deepEqual(shown, ['new A']);
});

test('seed 2296 replays Home, category, package, item, back, forward and reload', () => {
  let seed = 2296;
  const page = browser();
  const stack: HomeRoute[] = ['home'];
  let pos = 0;
  const routes: HomeRoute[] = ['home', 'recent', list, pack, item, { ...item, pack: '@other/footage' }];
  for (let step = 0; step < 1000; step++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const op = seed % 10;
    const current = stack[pos]!;
    if (op < 6) {
      const next = routes[op]!;
      visitHome(page, next);
      if (JSON.stringify(current) !== JSON.stringify(next)) stack.splice(++pos, Infinity, next);
    } else if (op === 6) {
      page.history.back();
      pos = Math.max(0, pos - 1);
    } else if (op === 7) {
      page.history.forward();
      pos = Math.min(stack.length - 1, pos + 1);
    } else if (op === 8 && typeof current !== 'string' && current.pack) {
      backMarket(page);
      if (typeof stack[pos - 1] === 'object') pos--;
      else stack[pos] = current.item ? { filter: current.filter, pack: current.pack } : list;
    }
    assert.deepEqual(readHome(page.location.href), stack[pos], String(step));
    assert.equal(page.history.state.other, 7);
  }
});
