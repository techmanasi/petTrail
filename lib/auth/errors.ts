// B1: the error for access rules. The HTTP adapters (B2, B3, B4) map these to
// httpError bodies with the given status.
export class AuthError extends Error {
  constructor(readonly status: 401 | 403 | 404 | 409, readonly code: string, message: string) {
    super(message);
    this.name = "AuthError";
  }
}
