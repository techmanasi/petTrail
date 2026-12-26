import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import Home from "./page";

it("renders the scaffold heading on the server", () => {
  expect(renderToStaticMarkup(Home())).toContain("<h1>PetTrail</h1>");
});
