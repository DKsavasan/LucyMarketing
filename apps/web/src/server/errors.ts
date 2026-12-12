/** Thrown on purpose: the message is written for the person using the app and is shown as it is. */
export class UserError extends Error {
  readonly field?: string;
  constructor(message: string, field?: string) {
    super(message);
    this.name = "UserError";
    this.field = field;
  }
}

/** Signed in, right workspace, but the role is too low. */
export class AccessError extends UserError {
  constructor(message: string) { super(message); this.name = "AccessError"; }
}
