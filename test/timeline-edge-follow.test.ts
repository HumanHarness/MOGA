// Playhead-follows-edge-trim on the timeline panel (studio/features/edge-follow-state.ts): default off, header click
// toggles saved state, shortcut short tap toggles saved state, shortcut press-and-hold temporarily flips effective
// state (including mid-drag) and restores the playhead cleanly on release or drag end.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createEdgeFollowController, edgePreviewTime, HOLD_MS, matchesKeystrokeUp } from '../studio/features/edge-follow-state.ts';

function harness(initialSaved = false, initialPlayhead = 2) {
  let saved = initialSaved;
  let playhead = initialPlayhead;
  let now = 1000;
  const playheadWrites: number[] = [];
  const heldEvents: boolean[] = [];
  const tapToggles: boolean[] = [];
  const ctl = createEdgeFollowController({
    getSaved: () => saved,
    setSaved: (on) => {
      saved = on;
    },
    onHeldChange: (h) => heldEvents.push(h),
    onTapToggle: (on) => tapToggles.push(on),
    readPlayhead: () => playhead,
    setPlayhead: (t) => {
      playhead = t;
      playheadWrites.push(t);
    },
    now: () => now,
  });
  return {
    ctl,
    saved: () => saved,
    playhead: () => playhead,
    playheadWrites,
    heldEvents,
    tapToggles,
    advance: (ms: number) => {
      now += ms;
      return now;
    },
    setPlayhead: (t: number) => {
      playhead = t;
    },
  };
}

test('default off: dragging head or tail edge does not move or overwrite the playhead', () => {
  const h = harness(false, 2.5);
  assert.equal(h.ctl.effective(), false);
  h.ctl.startDrag({ edge: 'tail', to: 3, fps: 30, restoreAt: 2.5 });
  h.ctl.moveDrag('tail', 4, 30);
  h.ctl.moveDrag('tail', 4.5, 30);
  h.ctl.endDrag();
  assert.equal(h.playhead(), 2.5);
  assert.deepEqual(h.playheadWrites, []);

  h.ctl.startDrag({ edge: 'head', to: 1, fps: 30, restoreAt: 2.5 });
  h.ctl.moveDrag('head', 0.5, 30);
  h.ctl.endDrag();
  assert.equal(h.playhead(), 2.5);
  assert.deepEqual(h.playheadWrites, []);
});

test('header toggle switches saved state; when on, edge drag previews head/tail frame and restores on end', () => {
  const h = harness(false, 2);
  assert.equal(h.ctl.toggle(), true);
  assert.equal(h.saved(), true);
  assert.equal(h.ctl.effective(), true);

  // tail drag previews last frame (to - 1/fps) and restores on end
  h.ctl.startDrag({ edge: 'tail', to: 3, fps: 30, restoreAt: 2 });
  h.ctl.moveDrag('tail', 4, 30);
  assert.equal(h.playhead(), edgePreviewTime('tail', 4, 30));
  h.ctl.moveDrag('tail', 4.5, 30);
  assert.equal(h.playhead(), edgePreviewTime('tail', 4.5, 30));
  h.ctl.endDrag();
  assert.equal(h.playhead(), 2);

  // head drag previews first frame (to) and clamps at 0
  h.ctl.startDrag({ edge: 'head', to: 1, fps: 30, restoreAt: 2 });
  h.ctl.moveDrag('head', 0.5, 30);
  assert.equal(h.playhead(), 0.5);
  h.ctl.endDrag();
  assert.equal(h.playhead(), 2);

  // clicking header again turns it off
  assert.equal(h.ctl.toggle(), false);
  assert.equal(h.saved(), false);
  assert.equal(h.ctl.effective(), false);
});

test('short tap of shortcut toggles saved state cleanly without flickering effective state', () => {
  const h = harness(false, 2);
  h.ctl.keyDown('d');
  assert.equal(h.ctl.held(), true);
  assert.equal(h.ctl.effective(), true);
  h.advance(HOLD_MS - 50);
  assert.equal(h.ctl.keyUp({ key: 'd', code: 'KeyD' }), true);
  assert.equal(h.ctl.held(), false);
  assert.equal(h.saved(), true);
  assert.equal(h.ctl.effective(), true);
  assert.deepEqual(h.tapToggles, [true]);

  // second short tap toggles back off
  h.ctl.keyDown('d');
  assert.equal(h.ctl.effective(), false);
  h.advance(80);
  assert.equal(h.ctl.keyUp({ key: 'd', code: 'KeyD' }), true);
  assert.equal(h.saved(), false);
  assert.equal(h.ctl.effective(), false);
  assert.deepEqual(h.tapToggles, [true, false]);
});

test('press-and-hold longer than HOLD_MS temporarily flips effective state and reverts on release', () => {
  const h = harness(false, 2);
  h.ctl.keyDown('d');
  assert.equal(h.ctl.effective(), true);
  h.advance(HOLD_MS);
  h.ctl.keyUp({ key: 'd', code: 'KeyD' });
  assert.equal(h.ctl.held(), false);
  assert.equal(h.saved(), false);
  assert.equal(h.ctl.effective(), false);
  assert.deepEqual(h.tapToggles, []);

  // works in reverse when saved is ON
  h.ctl.toggle();
  assert.equal(h.saved(), true);
  h.ctl.keyDown('d');
  assert.equal(h.ctl.effective(), false);
  h.advance(HOLD_MS + 100);
  h.ctl.keyUp({ key: 'd', code: 'KeyD' });
  assert.equal(h.saved(), true);
  assert.equal(h.ctl.effective(), true);
});

test('holding shortcut across a quick edge drag (< HOLD_MS) still reverts instead of toggling', () => {
  const h = harness(false, 2);
  h.ctl.keyDown('d');
  assert.equal(h.ctl.effective(), true);
  h.advance(40);
  h.ctl.startDrag({ edge: 'tail', to: 3, fps: 30, restoreAt: 2 });
  h.ctl.moveDrag('tail', 4, 30);
  assert.equal(h.playhead(), edgePreviewTime('tail', 4, 30));
  h.advance(40);
  h.ctl.endDrag();
  assert.equal(h.playhead(), 2);
  h.advance(40); // total 120ms < HOLD_MS, but an edge drag occurred while held
  h.ctl.keyUp({ key: 'd', code: 'KeyD' });
  assert.equal(h.saved(), false);
  assert.equal(h.ctl.effective(), false);
  assert.deepEqual(h.tapToggles, []);
});

test('mid-drag hold from OFF jumps playhead immediately and restores when key releases mid-drag', () => {
  const h = harness(false, 2);
  h.ctl.startDrag({ edge: 'tail', to: 3, fps: 30, restoreAt: 2 });
  h.ctl.moveDrag('tail', 4, 30);
  assert.equal(h.playhead(), 2);

  // press and hold shortcut mid-drag: playhead jumps immediately to dragged edge
  h.ctl.keyDown('d');
  assert.equal(h.ctl.effective(), true);
  assert.equal(h.playhead(), edgePreviewTime('tail', 4, 30));

  // further moves keep tracking the dragged edge
  h.ctl.moveDrag('tail', 4.5, 30);
  assert.equal(h.playhead(), edgePreviewTime('tail', 4.5, 30));

  // release shortcut mid-drag (even < HOLD_MS): playhead restores immediately, saved stays OFF
  h.advance(100);
  h.ctl.keyUp({ key: 'd', code: 'KeyD' });
  assert.equal(h.saved(), false);
  assert.equal(h.ctl.effective(), false);
  assert.equal(h.playhead(), 2);

  // continuing to drag leaves playhead untouched
  const writesBefore = h.playheadWrites.length;
  h.ctl.moveDrag('tail', 5, 30);
  h.ctl.endDrag();
  assert.equal(h.playhead(), 2);
  assert.equal(h.playheadWrites.length, writesBefore);
});

test('mid-drag hold from OFF restores playhead if drag ends while shortcut is still held', () => {
  const h = harness(false, 2);
  h.ctl.startDrag({ edge: 'head', to: 1, fps: 30, restoreAt: 2 });
  h.ctl.moveDrag('head', 0.5, 30);
  assert.equal(h.playhead(), 2);

  h.ctl.keyDown('d');
  assert.equal(h.playhead(), 0.5);

  h.ctl.endDrag();
  assert.equal(h.playhead(), 2);

  h.advance(80);
  h.ctl.keyUp({ key: 'd', code: 'KeyD' });
  assert.equal(h.saved(), false);
  assert.equal(h.ctl.effective(), false);
});

test('mid-drag hold from ON restores playhead while held and resumes preview on key release', () => {
  const h = harness(true, 2);
  h.ctl.startDrag({ edge: 'tail', to: 3, fps: 30, restoreAt: 2 });
  h.ctl.moveDrag('tail', 4, 30);
  assert.equal(h.playhead(), edgePreviewTime('tail', 4, 30));

  // hold shortcut mid-drag to temporarily stop following: playhead restores immediately
  h.ctl.keyDown('d');
  assert.equal(h.ctl.effective(), false);
  assert.equal(h.playhead(), 2);

  // dragging while held does not move playhead
  h.ctl.moveDrag('tail', 4.5, 30);
  assert.equal(h.playhead(), 2);

  // releasing shortcut mid-drag resumes following at the current edge position
  h.advance(120);
  h.ctl.keyUp({ key: 'd', code: 'KeyD' });
  assert.equal(h.saved(), true);
  assert.equal(h.ctl.effective(), true);
  assert.equal(h.playhead(), edgePreviewTime('tail', 4.5, 30));

  // finishing drag restores playhead to 2
  h.ctl.endDrag();
  assert.equal(h.playhead(), 2);
});

test('window blur (cancelHold) and cancelled keyup release hold without toggling and restore mid-drag playhead', () => {
  const h = harness(false, 2);
  h.ctl.startDrag({ edge: 'tail', to: 3, fps: 30, restoreAt: 2 });
  h.ctl.moveDrag('tail', 4, 30);
  h.ctl.keyDown('d');
  assert.equal(h.playhead(), edgePreviewTime('tail', 4, 30));

  h.ctl.cancelHold();
  assert.equal(h.ctl.held(), false);
  assert.equal(h.saved(), false);
  assert.equal(h.playhead(), 2);
  h.ctl.endDrag();

  // cancelled keyup during a quick tap does not toggle saved
  h.ctl.keyDown('d');
  h.advance(50);
  h.ctl.keyUp({ key: 'd', code: 'KeyD', cancelled: true });
  assert.equal(h.ctl.held(), false);
  assert.equal(h.saved(), false);
});

test('unrelated key releases are ignored while held, and matchesKeystrokeUp handles modifiers and codes', () => {
  const h = harness(false, 2);
  h.ctl.keyDown('d');
  assert.equal(h.ctl.keyUp({ key: 'Shift', code: 'ShiftLeft' }), false);
  assert.equal(h.ctl.held(), true);
  assert.equal(h.ctl.keyUp({ key: 'd', code: 'KeyD' }), true);
  assert.equal(h.ctl.held(), false);

  // macOS Option+D produces key "∂" with code "KeyD"
  assert.equal(matchesKeystrokeUp('alt+d', { key: '∂', code: 'KeyD' }), true);
  assert.equal(matchesKeystrokeUp('alt+d', { key: 'Alt', code: 'AltLeft' }), true);
  assert.equal(matchesKeystrokeUp('shift+d', { key: 'D', code: '' }), true);
  assert.equal(matchesKeystrokeUp('d', { key: 's', code: 'KeyS' }), false);
  assert.equal(matchesKeystrokeUp('space', { key: ' ', code: 'Space' }), true);
});
