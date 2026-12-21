import { check } from '../tlc.mjs';

check(import.meta.dirname, 'ProjectTabs', { ProjectTabs: 'pass', StalePin: 'Current violated' }, [
  { module: 'Reconnect', expect: { Reconnect: 'pass', LateHistory: 'Current violated', ReusedPath: 'RightFile violated', LostQueue: 'NoLoss violated' } },
  { module: 'TwoQueues', expect: { TwoQueues: 'pass', LateBinding: 'RightOwner violated', CancelPath: 'Accounted violated' } },
  { module: 'Exit', expect: { Exit: 'pass', CachedRead: 'Confirmed violated', OldWriter: 'RightFile violated', EarlyExit: 'NoLoss violated' } },
  { module: 'Move', expect: { Move: 'pass', BaseOnly: 'RightFile violated' } },
]);
