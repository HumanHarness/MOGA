// Copying a name, an id or a message's words from a menu, said on the snack bar so the person knows it went.
import { Clipboard } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { tell, tellError } from '../store';
import { errorWords } from './error-words';

/** Puts `text` on the clipboard and says so: `what` names it ("teaser", "the message"). */
export async function copy(text: string, what: string) {
  try {
    await Clipboard.writeText(text);
    tell(tr('menu.copied', { what }));
    return true;
  } catch (e) {
    tellError(errorWords(e), e);
    return false;
  }
}
