// The page's side of the stages its engine worker drives (stage-remote.ts): each stage an iframe here, by number.
import { StagePage } from './stage.ts';
import { moving, type Handlers } from './rpc.ts';

// in the page a stage is always this page's own
const stages = new Map<number, StagePage>();
let next = 0;
const of = (id: number) => {
  const s = stages.get(id);
  if (!s) throw new Error(`no stage ${id}`);
  return s;
};

export const stageHandlers: Handlers = {
  async 'stage.show'(payload: { doc: { meta?: { width?: number; height?: number } }; tokens: unknown }) {
    const s = (await StagePage.show(payload)) as StagePage;
    const id = ++next;
    stages.set(id, s);
    return { id, meta: s.meta, errors: [...s.errors] };
  },
  async 'stage.reload'(id: number, payload: { doc: { meta?: { width?: number; height?: number } }; tokens: unknown }) {
    const s = of(id);
    await s.reload(payload);
    return { id, meta: s.meta, errors: [...s.errors] };
  },
  async 'stage.evaluate'(id: number, source: string, arg: unknown) {
    const s = of(id);
    // the function came as its source, as Playwright sends one; it runs in the stage's own window
    const value = await s.evaluateSource(source, arg);
    return { value, errors: [...s.errors] };
  },
  async 'stage.capture'(id: number, n: number, scale: number, alpha: boolean) {
    const s = of(id);
    const bitmap = await s.captureBitmap(n, scale, alpha);
    return moving({ bitmap, errors: [...s.errors] }, [bitmap]);
  },
  async 'stage.pixels'(id: number, n: number, scale: number, alpha: boolean) {
    const s = of(id);
    const p = await s.pixels(n, scale, alpha);
    return moving({ ...p, errors: [...s.errors] }, [p.data]);
  },
  async 'stage.close'(id: number) {
    const s = stages.get(id);
    stages.delete(id);
    await s?.close();
  },
};
