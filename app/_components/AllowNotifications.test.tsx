import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { NotificationsView, type NotifyState } from "./AllowNotifications";

const view = (state: NotifyState) =>
  renderToStaticMarkup(<NotificationsView state={state} busy={false} error="" onAllow={() => {}} onStop={() => {}} />);

describe("AllowNotifications", () => {
  it("offers to allow only while off, and to stop only while on", () => {
    expect(view("off")).toContain("Allow notifications");
    expect(view("on")).toContain("Turn off on this device");
    for (const state of ["loading", "unsupported", "unavailable", "blocked"] as const) expect(view(state)).not.toContain("<button");
  });
});
