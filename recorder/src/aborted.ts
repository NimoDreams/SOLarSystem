/** A job or request stopped on request (shutdown), not because anything went wrong. */
export class AbortedError extends Error {
  constructor() {
    super('aborted');
  }
}
