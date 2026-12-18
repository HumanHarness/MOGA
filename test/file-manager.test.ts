// Showing a file opens a window on the person's screen: only a person asks for one, never a test, a check or CI.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileManagerCommand, showInFileManager, unattended } from '../ops/file-manager.ts';

test('a test, a check or CI never opens a file manager window on the screen; a person asking does', () => {
  // test/home.ts marks every test process, so the reveal above opened no Finder or Explorer window
  assert.equal(process.env.MOGA_UNATTENDED, '1');
  assert.equal(showInFileManager('/nowhere/film.mp4'), false);
  assert.equal(unattended({ CI: 'true' }), true);
  assert.equal(unattended({ NODE_TEST_CONTEXT: 'child-v8' }), true);
  assert.equal(unattended({}), false);
  assert.equal(unattended({ MOGA_UNATTENDED: '0' }), false);
  assert.deepEqual(fileManagerCommand('/a/b.mp4', 'darwin'), ['open', ['-R', '/a/b.mp4']]);
  assert.deepEqual(fileManagerCommand('C:\\a\\b.mp4', 'win32'), ['explorer.exe', ['/select,"C:\\a\\b.mp4"']]);
  assert.deepEqual(fileManagerCommand('/a/b.mp4', 'linux'), ['xdg-open', ['/a']]);
});
