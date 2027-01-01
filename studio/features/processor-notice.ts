// Says that no graphics card is used and the processor draws (#3275): the computer has none, or its driver cannot be used,
// as after an update of the driver until the computer is restarted. Said once while MOGA runs, as it stays so until then.
import { t as tr } from 'nsh/i18n';
import { tell } from '../error-notice';
import { note } from '../log';

let said = false;
/** `name`: what draws. */
export function processorDraws(name: string): void {
  if (said) return;
  said = true;
  note('warn', 'stage.processor', { msg: 'no graphics card can be used: the processor draws', data: { name } });
  tell(tr('preview.processor'), undefined, true);
}
