// Real panel and trim adapter. Stop before the write so the test can inspect the held frame without a project.
import { keymap, mount, View } from 'nsh';
import { setLocale } from 'nsh/i18n';
import { focusScope, newScope, ScopeContext } from '../scope';
import { panels } from '../panels';
import { playhead, tabs } from '../store';
import { bindShortcuts } from '../shortcuts';
import { cancelEdge, holdEdge, type EdgeDrag } from '../features/held-timing';
import { rows } from '../features/timeline-rows';
import { EdgeFollowKey, pressEdgeFollow } from '../features/timeline-edge-follow';
import { TIMELINE } from '../features/timeline-panel';
import { PanelHeader } from '../ui/panel';

const editor = newScope('main');
focusScope(editor);
tabs.of(editor).set([{ kind: 'tsx', name: 'compositions/film.tsx' }]);
playhead.of(editor).set(1);
const drag: EdgeDrag = { composition: 'film', element: 'title', edge: 'tail', at: 6, fps: 24, version: null };
function show(layout: 'layers' | 'tracks') {
  const tracks = layout === 'tracks';
  drag.element = tracks ? 'v1/title' : 'title';
  rows.of(editor).set({
    layout,
    duration: 8,
    fps: drag.fps,
    version: null,
    rows: [
      {
        id: tracks ? 'v1' : 'title',
        label: tracks ? 'Track 1' : 'Title',
        layer: tracks ? undefined : { type: 'text' },
        clips: [{ element: drag.element, name: 'Title', type: 'text', start: 2, end: 6 }],
      },
    ],
  });
}
show('layers');
bindShortcuts();
// NSH's keyboard.down only accepts modifiers. F2 starts the same hold as R. The real R release must end it.
keymap.bind({
  f2: pressEdgeFollow,
  f5: () => setLocale('en'),
  f6: () => show('tracks'),
  f7: () => holdEdge(drag, 4),
  f8: () => cancelEdge(drag),
  f9: () => holdEdge(drag, 5),
  f10: () => {
    drag.edge = 'head';
    drag.at = 2;
    holdEdge(drag, 3);
  },
});
function Timeline() {
  const panel = panels().find((p) => p.id === TIMELINE)!;
  return (
    <View class="flex-1 bg-surface-container-low">
      <EdgeFollowKey window="main" />
      <PanelHeader handle={TIMELINE} title={panel.title} icon={panel.icon} groups={panel.header} />
      {panel.render()}
    </View>
  );
}
mount(() => (
  <ScopeContext.Provider value={editor}>
    <Timeline />
  </ScopeContext.Provider>
));
