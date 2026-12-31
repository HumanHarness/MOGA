// Where a person starts a comment (批注, C, the preview's menu, the pick toolbar). The preview's tool goes back to Select
// first: a press on the frame then says what the words are about, a click an element and a drag an area, where the shape
// and pen tools would draw into the film (camera-tool.tsx selectTool closes the words the other way round).
import { selectTool } from './camera-tool';
import { commentOnPreviewed, sayAboutIt } from './feedback';

/** Words on what is picked. */
export function commentOnPick() {
  selectTool('select');
  sayAboutIt();
}
/** Words on what the preview shows, whole. */
export function commentOnFrame() {
  selectTool('select');
  commentOnPreviewed();
}
