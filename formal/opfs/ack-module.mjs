// Load the complete store module. Only Vite's glob and its external dependencies
// (the fake filesystem, peers, sentinel and unused project services) are substituted.
import { registerHooks } from 'node:module';
import { readFileSync } from 'node:fs';

let sequence = 0;
export async function store(deps) {
  const url = new URL('../../web/src/store.ts?tab=' + ++sequence, import.meta.url).href;
  const mocks = {
    './node/fs.ts': { default: deps.fs, touched: deps.touched, vol: {}, wentAway: new Set(), written: deps.written },
    './node/handles.ts': { backCold: null, backed: null, backWith: null, forget: null, inStorage: () => false },
    './let-go.ts': { onceLetGo: (_, act) => act() },
    './shared-files.ts': { bytesOf: null, coldReader: null, shareStored: () => ({ takeStored: null }) },
    './made-in-storage.ts': {
      canBack: () => false,
      hold: null,
      IN_STORAGE: Infinity,
      keepInStorage: null,
      madeThere: new Set(),
      makeInStorage: null,
      MEDIA: /$^/,
      readHandle: null,
      stopIn: null,
    },
    './budget.ts': { budgetSoon: null },
    '../../ops/project.ts': { REPO: '' },
    './words.ts': { language: null },
    '../../ops/components.ts': { addPrebuilt: null },
    '../../core/log.ts': { log: null },
    '../../ops/history.ts': { exclusiveAfter: null },
    './tabs.ts': {
      agreed: () => undefined,
      alone: (fn) => navigator.locks.request('moga-opfs', fn),
      hear() {},
      merge: null,
      merges: () => true,
      ownOnly: () => false,
      remember: deps.remember,
      tell: deps.tell,
    },
    './storage-loss.ts': {
      removedFolders: null,
      SENTINEL: '',
      Sentinel: class {
        idle() {
          return false;
        }
        look() {
          return 'kept';
        }
        due() {
          return false;
        }
      },
      startAlone: null,
      writtenIn: null,
    },
    './storage-emptied.ts': { emptiedUnder: null },
    '../../ops/projects.ts': { closeProject: null, idOf: null },
  };
  // modules of the store's that keep something of their tab: each tab has its own
  const perTab = ['./opfs-write.ts', './edit-times.ts'];
  globalThis.mirrorMocks = mocks;
  const hooks = registerHooks({
    resolve(id, context, next) {
      if (context.parentURL === url && perTab.includes(id)) return { shortCircuit: true, url: new URL(id + '?tab=' + sequence, url).href };
      if (context.parentURL !== url || !Object.hasOwn(mocks, id)) return next(id, context);
      const source = Object.keys(mocks[id])
        .map((key) => 'const v_' + key + ' = globalThis.mirrorMocks[' + JSON.stringify(id) + '].' + key + '; export {v_' + key + ' as ' + key + '};')
        .join('\n');
      return { shortCircuit: true, url: 'data:text/javascript,' + encodeURIComponent(source) + '#' + sequence };
    },
    load(id, context, next) {
      if (id !== url) return next(id, context);
      return { shortCircuit: true, format: 'module-typescript', source: 'import.meta.glob = () => ({});\n' + readFileSync(new URL(id), 'utf8') };
    },
  });
  try {
    return await import(url);
  } finally {
    hooks.deregister();
    delete globalThis.mirrorMocks;
  }
}
