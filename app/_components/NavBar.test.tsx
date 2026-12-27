import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { NavBar } from "./NavBar";

vi.mock("next/navigation", () => ({ usePathname: () => "/lost" }));

describe("NavBar", () => {
  it("links the two report forms and marks the current page", () => {
    const html = renderToStaticMarkup(<NavBar />);
    expect(html).toContain('aria-label="Main"');
    expect(html).toMatch(/aria-current="page"[^>]*href="\/lost"|href="\/lost"[^>]*aria-current="page"/);
    expect(html).toContain('href="/sighting"');
    expect(html.match(/aria-current/g)).toHaveLength(1);
  });

  it("keeps account actions in a menu that starts closed", () => {
    const html = renderToStaticMarkup(<NavBar />);
    expect(html).toContain('aria-expanded="false"');
    expect(html).toMatch(/id="pt-nav-menu"[^>]*hidden/);
  });
});
