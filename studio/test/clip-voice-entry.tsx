// A test-only entry: the app, plus F6, which opens compositions/voice.tsx (one <Audio id="voice">) in a TSX tab, and
// F2, which hides the chat so the tab column has room. clip-voice.test.tsx changes the clip's voice from its menu.
import { keymap } from 'nsh';
import { hide } from '../panels';
import { openTab } from '../store';
import '../App';

keymap.bind({ f2: () => hide('chat'), f6: () => openTab({ kind: 'tsx', name: 'compositions/voice.tsx' }) }, { when: 'always' });
