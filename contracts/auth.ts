// B1 lib/auth/ implements owner sessions, guest cookies and account upgrade.
import { z } from "zod";
import { id, nonempty, instant } from "./domain";
export const owner = z.strictObject({ id, login: nonempty });
export const credentials = z.strictObject({ login: nonempty, password: nonempty });
export const guest = z.strictObject({ id });
export const sessionCookie = z.strictObject({
  name: z.enum(["pettrail_guest", "pettrail_session"]), value: nonempty,
  httpOnly: z.literal(true), sameSite: z.literal("lax"), path: z.literal("/"), secure: z.boolean(), expires: instant,
});
export const guestSession = z.strictObject({ guest, cookie: sessionCookie.nullable() });
export type CurrentOwner = (request: Request) => Promise<z.infer<typeof owner> | null>;
export type GetOrCreateGuest = (request: Request) => Promise<z.infer<typeof guestSession>>;
export type Authenticate = (request: Request, input: z.infer<typeof credentials>) =>
  Promise<{ owner: z.infer<typeof owner>; cookie: z.infer<typeof sessionCookie> }>;
export type SignOut = (request: Request) => Promise<void>;
