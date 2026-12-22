// Either the pending record or the recovery files could not be saved. Keep the change pending until reconnect.
export class KeepFailed extends Error {
  constructor() {
    super('Unable to save the sync record. Check local storage and reconnect.');
  }
}
