// Exercise the real header controls without opening a camera or a project.
import { keymap, mount, signal, View } from 'nsh';
import { setLocale, t as tr } from 'nsh/i18n';
import { CAMERA, setCameraEnabled } from '../features/camera';
import { timelineHeader } from '../features/timeline-header';
import { panels } from '../panels';
import { focusScope, newScope, ScopeContext } from '../scope';
import { PanelHeader } from '../ui/panel';

const win = newScope('headers');
focusScope(win);
win.run(() => setCameraEnabled(true));
const width = signal(280);
keymap.bind({ f5: () => setLocale('en'), f6: () => width.set(720), f7: () => width.set(280), f8: () => width.set(140) }, { when: 'always' });
function Headers() {
  const camera = panels().find((p) => p.id === CAMERA)!;
  return (
    <View class="flex-1 bg-background p-(--space-4)">
      <View class="overflow-hidden bg-surface-container-low" style={{ width: width() }}>
        <PanelHeader
          handle={CAMERA}
          title={camera.title}
          icon={camera.icon}
          groups={camera.header}
          stack={[{ id: 'chat', title: tr('panel.hub'), icon: 'message-square-text' }, { id: 'exports', title: tr('panel.exports'), icon: 'download' }, camera]}
        />
        <PanelHeader handle="timeline" title={tr('panel.timeline')} icon="chart-no-axes-gantt" groups={timelineHeader} />
        <PanelHeader handle="graph" title={tr('panel.graph')} icon="workflow" floating />
      </View>
    </View>
  );
}
mount(() => (
  <ScopeContext.Provider value={win}>
    <Headers />
  </ScopeContext.Provider>
));
