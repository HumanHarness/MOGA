// The comment a guide's demo sends, followed until it is gone again (guides.ts): what is handed to an agent is only what
// the person wrote, for the film may be their own and an agent would really make the change. One task owns it from the
// press that sends it: it waits for the save, then for the comment to have been seen, and takes it back once. Leaving the
// guide counts as seen, so a guide closed before the save lands leaves nothing behind.
export type DemoComment = {
  /** The save has landed (or failed). */
  saved: boolean;
  /** Nothing is left to do: taken back, never kept, or failed and said so. */
  gone: boolean;
  /** It has been looked at, or the guide is left: it goes. */
  seen: () => void;
};

/** `saving`: what the send gave, the comment's id once it is saved (none: nothing was kept). */
export function followDemo(saving: unknown, takeBack: (id: string) => Promise<unknown>, failed: (e: unknown) => void): DemoComment {
  let seen = () => {};
  const looked = new Promise<void>((done) => (seen = done));
  const demo: DemoComment = { saved: false, gone: false, seen };
  void (async () => {
    try {
      const id = await saving;
      demo.saved = true;
      await looked;
      if (typeof id === 'string') await takeBack(id);
    } catch (e) {
      failed(e);
    }
    demo.saved = demo.gone = true;
  })();
  return demo;
}
