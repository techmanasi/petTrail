import type { CurrentOwner, GetOrCreateGuest, Authenticate, SignOut } from "@/contracts/auth";
import { NotImplemented } from "@/contracts/stub";

export const currentOwner: CurrentOwner = () => {
  throw new NotImplemented("B1 currentOwner");
};

export const getOrCreateGuest: GetOrCreateGuest = () => {
  throw new NotImplemented("B1 getOrCreateGuest");
};

export const signUp: Authenticate = () => {
  throw new NotImplemented("B1 signUp");
};

export const signIn: Authenticate = () => {
  throw new NotImplemented("B1 signIn");
};

export const signOut: SignOut = () => {
  throw new NotImplemented("B1 signOut");
};
