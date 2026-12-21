import { check } from '../tlc.mjs';

check(import.meta.dirname, 'Notifications', {
  Notifications: 'pass',
  RawSchemaThrow: 'NoUncodedRefusal AlwaysLocalized violated',
  DropRefusalCode: 'NoUncodedRefusal AlwaysLocalized violated',
  BypassErrorWords: 'AlwaysLocalized violated',
  OverwriteReadOnly: 'NoReadOnlyOverwrite violated',
});
