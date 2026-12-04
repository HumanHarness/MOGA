// node:crypto in the browser (web/src/node/crypto.ts): its digests read as Node's, base64url included, which the
// buffer polyfill lacks ("Unknown encoding: base64url" when a Hub package was imported on the web).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import nodeCrypto from 'node:crypto';
import { createHash } from '../web/src/node/crypto.ts';

test('createHash digests as Node does in hex, base64 and base64url', () => {
  for (const text of ['moga-project:/a', 'moga-project:/projects/大合成', '']) {
    for (const enc of ['hex', 'base64', 'base64url'] as const) {
      assert.equal(createHash('sha256').update(text).digest(enc), nodeCrypto.createHash('sha256').update(text).digest(enc), `${enc} of ${text}`);
    }
  }
});
