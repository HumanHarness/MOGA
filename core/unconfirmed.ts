/** The operation completed. Only its local storage acknowledgement is missing. */
export class Unconfirmed extends Error {
  readonly result: unknown;
  constructor(result: unknown) {
    super('Applied in this tab. Local storage is unconfirmed. Keep the tab open and do not repeat the operation.');
    this.result = result;
  }
}
