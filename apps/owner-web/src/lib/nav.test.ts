import { describe, expect, it } from "vitest";
import { navFor } from "./nav";

const hrefs = (role: "owner" | "staff") => navFor(role).flat().map((i) => i.href);

describe("navFor", () => {
  it("gives owners every page once", () => {
    expect(hrefs("owner")).toEqual(["/", "/floor", "/bills", "/kitchen", "/sales", "/reviews", "/ai", "/menu", "/tables"]);
  });

  it("gives staff only the pages the API lets them use", () => {
    expect(hrefs("staff")).toEqual(["/", "/floor", "/bills", "/kitchen"]);
  });
});
