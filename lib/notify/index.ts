import type { Notify, ShareLink } from "@/contracts/notify";
import { NotImplemented } from "@/contracts/stub";

export const notify: Notify = () => {
  throw new NotImplemented("N1 notify");
};

export const shareLink: ShareLink = () => {
  throw new NotImplemented("N1 shareLink");
};
