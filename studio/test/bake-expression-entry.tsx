import { keymap } from 'nsh';
import { openTab } from '../store';
import '../App';

keymap.bind({ f6: () => openTab({ kind: 'tsx', name: 'compositions/jump.tsx' }) }, { when: 'always' });
