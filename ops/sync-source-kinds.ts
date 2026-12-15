// Pages and components can carry the same pictures and fonts as a source package. Keep their
// bytes out of the text reader even when the file is nested inside the component.
import { BINARY, FILE_TYPES } from '../core/source-package-file.ts';

const componentBytes = new RegExp('^components/[^/]+/.+\\.(' + BINARY.join('|') + ')$', 'i');

export const SOURCE_KINDS = [
  { pattern: /^tool-panel\.json$/, projectFiles: true, read: 'json', when: 'live', what: 'the project tool panel' },
  { pattern: /^(components|pages|styles)\/(.*\/)?\./, read: 'bytes', when: 'local', what: 'private source files' },
  { pattern: /^styles\/[^/]+\/STYLE\.md$/, projectFiles: true, read: 'text', when: 'live', what: 'project style packages' },
  { pattern: componentBytes, projectFiles: true, read: 'bytes', when: 'live', what: 'component pictures and fonts' },
  { pattern: new RegExp('^pages/.+\\.(' + BINARY.join('|') + ')$', 'i'), projectFiles: true, read: 'bytes', when: 'live', what: 'page pictures and fonts' },
  { pattern: /^pages\/.+\.json$/, projectFiles: true, read: 'json', when: 'live', what: 'page data' },
  { pattern: new RegExp('^pages/.+\\.(' + FILE_TYPES.join('|') + ')$', 'i'), projectFiles: true, read: 'text', when: 'live', what: 'project pages' },
] as const;

/** Older rooms kept a UTF-8 decoding of each component picture or font. */
function legacyComponent(file: string, value: unknown): value is string {
  return typeof value === 'string' && componentBytes.test(file);
}

/** Never write over local bytes with legacy text. A fresh copy can still recover a lossless
 * decoding (for example SVG), but it must not write replacement characters as a picture. */
export function skipLegacyWrite(file: string, value: unknown, have: unknown): boolean {
  return legacyComponent(file, value) && (have !== undefined || value.includes('\ufffd'));
}

/** A missing file or the lossy text written by an older copy must neither delete nor repair the
 * room's value. An intact original can supply its bytes until another copy replaces or removes it.
 * When that happens an unchanged original is not an offline edit to send back over the new version. */
export function keepLegacy(file: string, value: unknown, read: () => Buffer, replaced?: (file: string) => boolean): boolean {
  if (!legacyComponent(file, value)) return false;
  try {
    const bytes = read();
    const text = bytes.toString('utf8');
    if (text === value && replaced?.(file)) return true;
    return text.includes('\ufffd') && bytes.equals(new TextEncoder().encode(text));
  } catch {
    return true;
  }
}
