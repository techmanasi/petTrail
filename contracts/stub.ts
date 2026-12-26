// F3 contracts/ supplies the common error for downstream implementation stubs.
export class NotImplemented extends Error {
  constructor(task: string) {
    super(`Not implemented: ${task}`);
    this.name = "NotImplemented";
  }
}
