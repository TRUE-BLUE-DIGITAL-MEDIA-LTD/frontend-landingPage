import { describe, expect, it, vi } from "vitest";
import { anchorNavigation, followAnchor } from "./anchor-navigation";

const HOME = "https://bestdeals.com/";
const PROMO = "https://bestdeals.com/promo?utm=a";

describe("anchorNavigation", () => {
  it("loads another route of the same domain as a full document", () => {
    expect(anchorNavigation("https://bestdeals.com/promo", HOME)).toBe("document");
    expect(anchorNavigation("/promo", HOME)).toBe("document");
    expect(anchorNavigation("/promo/summer", PROMO)).toBe("document");
  });

  it("loads the home route as a full document when leaving another route", () => {
    expect(anchorNavigation("/", PROMO)).toBe("document");
    expect(anchorNavigation("https://bestdeals.com/", PROMO)).toBe("document");
  });

  it("treats a different query string as another page", () => {
    expect(anchorNavigation("/?variant=b", HOME)).toBe("document");
    expect(anchorNavigation("/promo", PROMO)).toBe("document");
  });

  it("keeps the router for in-page and same-page links", () => {
    expect(anchorNavigation("#prices", HOME)).toBe("router");
    expect(anchorNavigation("https://bestdeals.com/#prices", HOME)).toBe("router");
    expect(anchorNavigation(HOME, HOME)).toBe("router");
    expect(anchorNavigation("", PROMO)).toBe("router");
    expect(anchorNavigation("/promo/?utm=a#top", PROMO)).toBe("router");
  });

  it("keeps the router for external and non-http links", () => {
    expect(anchorNavigation("https://www.ds88trk.com/offer", HOME)).toBe("router");
    expect(anchorNavigation("http://bestdeals.com/promo", HOME)).toBe("router");
    expect(anchorNavigation("mailto:hi@bestdeals.com", HOME)).toBe("router");
    expect(anchorNavigation("tel:+123", HOME)).toBe("router");
  });

  it("keeps the router when the href cannot be parsed", () => {
    expect(anchorNavigation("https://", HOME)).toBe("router");
    expect(anchorNavigation("/promo", "not a url")).toBe("router");
    expect(anchorNavigation(null, HOME)).toBe("router");
  });
});

describe("followAnchor", () => {
  const nav = () => ({ assign: vi.fn(), push: vi.fn() });

  it("assigns the location for a same-domain route and never calls the router", () => {
    const n = nav();
    expect(followAnchor("https://bestdeals.com/promo", HOME, n)).toBe("document");
    expect(n.assign).toHaveBeenCalledWith("https://bestdeals.com/promo");
    expect(n.push).not.toHaveBeenCalled();
  });

  it("pushes through the router for an offer link", () => {
    const n = nav();
    expect(followAnchor("https://www.ds88trk.com/offer", HOME, n)).toBe("router");
    expect(n.push).toHaveBeenCalledWith("https://www.ds88trk.com/offer");
    expect(n.assign).not.toHaveBeenCalled();
  });
});
