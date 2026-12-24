// Live sync installs the same format reader that the preview uses on its own.
import { useTsxParser } from '../core/sync-patch.ts';
import { loadFormat } from './format-load.ts';
import { parseTsx } from './tsx-format-reader.ts';

export { checkTsx, parseTsx, printTsx, TsxError, tsxLines } from './tsx-format-reader.ts';

useTsxParser(parseTsx, loadFormat);
