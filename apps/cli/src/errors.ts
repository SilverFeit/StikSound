/** A user/tool request that cannot be executed (bad flag, bad path, conflicting options). */
export class CliInputError extends Error {
  public readonly code: string;

  constructor(message: string, code = "invalid-input") {
    super(message);
    this.name = "CliInputError";
    this.code = code;
  }
}
