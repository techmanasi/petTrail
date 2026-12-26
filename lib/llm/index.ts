import type { GetModel } from "@/contracts/llm";
import { NotImplemented } from "@/contracts/stub";

export const getModel: GetModel = () => {
  throw new NotImplemented("L1 getModel");
};
