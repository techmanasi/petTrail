import type { CreditReport, SendGuestMessage } from "@/contracts/balance";
import { NotImplemented } from "@/contracts/stub";

export const creditReport: CreditReport = () => {
  throw new NotImplemented("B4 creditReport");
};

export const sendGuestMessage: SendGuestMessage = () => {
  throw new NotImplemented("B4 sendGuestMessage");
};
