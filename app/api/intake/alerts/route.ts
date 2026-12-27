import { createAlertHandlers } from "./handlers";

const handlers = createAlertHandlers();

export const GET = handlers.get;
export const PUT = handlers.set;
