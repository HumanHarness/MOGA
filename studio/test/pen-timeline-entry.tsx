// A TSX tab with the preview's drawing tools and the real timeline panel. No file change events.
// F5 holds row replies at the transport so the test can deliver them in either order.
import { keymap, mount, signal, View } from 'nsh';
import { editTop } from '../../core/node-edits.ts';
import type { TsxEl } from '../../core/tsx-tree.ts';
import { projectId } from '../api';
import { panels } from '../panels';
import { focusScope, newScope, ScopeContext } from '../scope';
import { bindShortcuts } from '../shortcuts';
import { openTab, refresh, selection } from '../store';
import { PenOverlay, penMove, penPress, penRelease } from '../features/pen-tool';
import { PreviewTools } from '../features/preview-tools';
import { TIMELINE } from '../features/timeline-panel';
import { keyParams, rows } from '../features/timeline-rows';
import { TsxNodes } from '../features/tsx-nodes';
import { tsxOpen } from '../features/tsx-open';

const editor = newScope('pen');
focusScope(editor);
const path = 'compositions/pen.tsx';
const empty = 'compositions/empty.tsx';
const wrongReads = signal(0);
const attrs = { width: '{640}', height: '{360}', duration: '{3}', fps: '{30}' };
const history: TsxEl[] = [{ id: 'pen', tag: 'Composition', attrs, children: [] }];
let at = 0;
let hold = false;
const pending: (() => void)[] = [];
const waits = signal(0);
const ok = (result: unknown) => Response.json({ ok: true, result });
const file = (name = path) => {
  const root = [name === empty ? { ...history[0], id: 'empty' } : history[at]];
  return ok({ origin: name, tree: { $tsx: 1, tops: [], form: 'value', root }, text: JSON.stringify(root), lines: [] });
};
const transport = globalThis.fetch;
globalThis.fetch = async (url, init) => {
  const op = String(url).split('/p/pen/api/ops/')[1];
  if (!op) return transport(url, init);
  const input = JSON.parse(String(init?.body));
  switch (op) {
    case 'info':
      return ok({ id: 'pen', compositions: ['pen', 'empty'].map((name) => ({ name, format: 'tsx' })) });
    case 'undo':
    case 'redo':
      at += op === 'undo' ? -1 : 1;
      return ok({ message: op });
    case 'write_tsx_nodes': {
      if (input.tsxEdit?.ifOrigin !== path) throw new Error('Wrong drawing identity');
      const { edit } = input.tsxEdit;
      const comp = history[at]!;
      // Shape insertion is covered separately (#2306). Here the shape tool gets a successful write.
      const added =
        edit.node.tag === 'Rect'
          ? { ok: true, layer: { ...comp, children: [...comp.children, { ...edit.node, children: [] }] } }
          : editTop(comp, edit);
      if (!added.ok) throw new Error('Drawing refused');
      history.splice(at + 1, Infinity, added.layer);
      at++;
      return file();
    }
    case 'read_tsx':
      return file(input.path);
    case 'element_params':
      if (input.composition === empty) wrongReads.set(wrongReads() + 1);
      return ok({ params: [], keys: [], start: 0, end: 3, fps: 30 });
    case 'timeline_rows': {
      if (input.composition === empty) return ok({ version: 'empty', layout: 'layers', duration: 3, fps: 30, rows: [] });
      if (input.composition !== path) throw new Error('Wrong composition');
      const data = history[at]!.children.map(({ id, tag, children }) => ({
        id,
        label: id,
        layer: { type: tag },
        tsx: { tag, path: 'pen/' + id, children: children.map((c) => c.id), keyed: false },
        clips: [{ element: id, type: tag, start: 0, end: 3 }],
      })).reverse();
      const reply = ok({ version: String(at), layout: 'layers', duration: 3, fps: 30, rows: data });
      if (hold) await new Promise<void>((resolve) => waits.set(pending.push(resolve)));
      return reply;
    }
    default:
      return ok([]);
  }
};
editor.run(() => {
  projectId.set('pen');
  openTab({ kind: 'tsx', name: path });
});
const point = (x: number, y: number) => ({ pageX: x, pageY: y, locationX: x, locationY: y, modifiers: { shift: false, platform: false } });
const answer = (last: boolean) => {
  (last ? pending.pop() : pending.shift())?.();
  waits.set(pending.length);
};
keymap.bind(
  {
    f2: () => editor.run(() => void refresh()),
    f3: () => answer(false),
    f4: () => answer(true),
    f5: () => {
      hold = true;
    },
    f6: () =>
      editor.run(() => {
        for (const p of [point(90, 246), point(246, 96), point(398, 210)]) {
          penPress(p, 1);
          penRelease();
        }
      }),
    f7: () =>
      editor.run(() => {
        penPress(point(90, 246), 1);
        penRelease();
      }),
    f8: () =>
      editor.run(() => {
        penPress(point(100, 100), 1);
        penMove(point(220, 200), 1);
        penRelease();
      }),
    f9: () => editor.run(() => openTab({ kind: 'tsx', name: empty })),
  },
  { when: 'always' },
);
const status = () => [tsxOpen()?.tree.root[0]?.children.length, rows()?.version, waits(), selection()?.layer].join('/');
mount(() => {
  bindShortcuts();
  return (
    <ScopeContext.Provider value={editor}>
      <View class="flex-1 bg-background">
        <View class="h-14 flex-row items-center justify-end px-(--space-4)" testID={'state-' + status()}>
          <PreviewTools on />
        </View>
        <View class="h-72 flex-row" testID={'params-' + Object.keys(keyParams()).length + '-wrong-' + wrongReads()}>
          <View
            class="w-64"
            testID="layers"
            accessibilityLabel={tsxOpen()
              ?.tree.root[0]?.children.map((c) => c.id)
              .join(',')}
          >
            <TsxNodes />
          </View>
          <View class="flex-1 bg-surface-container">
            <PenOverlay k={1} ax={0} ay={0} />
          </View>
        </View>
        {panels()
          .find((p) => p.id === TIMELINE)!
          .render()}
      </View>
    </ScopeContext.Provider>
  );
});
