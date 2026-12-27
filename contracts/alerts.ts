// Owner-wide alert settings. "off" turns alerts back on; "always" pauses until then.
import { z } from "zod";
import { instant } from "./domain";

export const alertKind = z.enum(["sighting", "nearby"]);
export const pause = z.enum(["off", "1h", "6h", "12h", "1d", "always"]);
// paused with until null means paused until the owner turns alerts on.
const alertState = z.strictObject({ paused: z.boolean(), until: instant.nullable() });
export const alertSettings = z.strictObject({ sighting: alertState, nearby: alertState });
export const setPause = z.strictObject({ kind: alertKind, pause });
export type AlertSettings = z.infer<typeof alertSettings>;
export type AlertKind = z.infer<typeof alertKind>;
export type Pause = z.infer<typeof pause>;
