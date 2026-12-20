import { describe, expect, it } from "vitest";
import {
  isAssetPath,
  normalizeRoute,
  normalizeUnmatchedPathMode,
  resolveRoute,
  RoutedLander,
} from "./resolve-route";

type L = RoutedLander & { id: string };
const lander = (id: string, route: string | null, routeWildcard?: boolean): L =>
  routeWildcard === undefined ? { id, route } : { id, route, routeWildcard };
const ids = (r: ReturnType<typeof resolveRoute<L>>) =>
  r.kind === "pool" ? r.landers.map((l) => l.id) : r.kind;

describe("normalizeRoute", () => {
  it("reads the home route as null", () => {
    for (const home of [null, undefined, "", "/", "//", "  ", "/?utm=1"]) {
      expect(normalizeRoute(home)).toBeNull();
    }
  });

  it("keeps a canonical route as it is", () => {
    expect(normalizeRoute("/home")).toBe("/home");
    expect(normalizeRoute("/promo/summer")).toBe("/promo/summer");
    expect(normalizeRoute("/a_b/C-1")).toBe("/a_b/C-1");
  });

  it("adds the leading slash a legacy value lacks", () => {
    expect(normalizeRoute("promo")).toBe("/promo");
    expect(normalizeRoute("profile/oxy")).toBe("/profile/oxy");
  });

  it("drops trailing and doubled slashes, whitespace, query and hash", () => {
    expect(normalizeRoute("/promo/")).toBe("/promo");
    expect(normalizeRoute("//promo//summer//")).toBe("/promo/summer");
    expect(normalizeRoute(" /promo ")).toBe("/promo");
    expect(normalizeRoute("/promo?utm_source=x")).toBe("/promo");
    expect(normalizeRoute("/promo#top")).toBe("/promo");
  });

  it("is case sensitive", () => {
    expect(normalizeRoute("/Promo")).toBe("/Promo");
  });
});

describe("normalizeUnmatchedPathMode", () => {
  it("keeps the three known modes", () => {
    expect(normalizeUnmatchedPathMode("home")).toBe("home");
    expect(normalizeUnmatchedPathMode("redirect_home")).toBe("redirect_home");
    expect(normalizeUnmatchedPathMode("not_found")).toBe("not_found");
  });

  it("falls back to not_found for absent or unknown values", () => {
    for (const value of [undefined, null, "", "HOME", "nope", 1]) {
      expect(normalizeUnmatchedPathMode(value)).toBe("not_found");
    }
  });
});

describe("isAssetPath", () => {
  it("is true when the last segment has a file extension", () => {
    for (const path of [
      "/favicon.ico",
      "/robots.txt",
      "/sitemap.xml",
      "/images/hero.png",
      "/promo/app.js.map",
      "/site.webmanifest",
      "/favicon.ico?v=2",
    ]) {
      expect(isAssetPath(path)).toBe(true);
    }
  });

  it("is true for Next's own namespace", () => {
    expect(isAssetPath("/_next/static/chunks/main")).toBe(true);
    expect(isAssetPath("/_next/image")).toBe(true);
  });

  it("is false for page paths", () => {
    for (const path of ["/", "", "/home", "/promo/summer", "/v1.2/promo", "/promo/"]) {
      expect(isAssetPath(path)).toBe(false);
    }
  });
});

describe("resolveRoute", () => {
  const landers = [
    lander("home-a", null, false),
    lander("home-b", null, false),
    lander("promo-a", "/promo", false),
    lander("promo-b", "/promo", false),
    lander("shop", "/shop", true),
    lander("shop-sale", "/shop/sale", true),
    lander("deep", "/promo/summer", false),
  ];

  it('serves the home pool for "/"', () => {
    for (const path of ["/", "", null, undefined, "/?utm=1"]) {
      const r = resolveRoute(landers, path, "not_found");
      expect(r).toMatchObject({ kind: "pool", route: null });
      expect(ids(r)).toEqual(["home-a", "home-b"]);
    }
  });

  it('serves an empty home pool for "/" whatever the unmatched mode', () => {
    for (const mode of ["home", "not_found", "redirect_home", undefined]) {
      expect(resolveRoute([lander("p", "/promo")], "/", mode)).toEqual({
        kind: "pool",
        route: null,
        landers: [],
      });
    }
  });

  it("matches a route exactly, with every lander of that route", () => {
    const r = resolveRoute(landers, "/promo", "not_found");
    expect(r).toMatchObject({ kind: "pool", route: "/promo" });
    expect(ids(r)).toEqual(["promo-a", "promo-b"]);
    expect(ids(resolveRoute(landers, "/promo/summer"))).toEqual(["deep"]);
  });

  it("ignores a trailing slash and query string on the request", () => {
    expect(ids(resolveRoute(landers, "/promo/"))).toEqual(["promo-a", "promo-b"]);
    expect(ids(resolveRoute(landers, "/promo?utm=1"))).toEqual(["promo-a", "promo-b"]);
  });

  it("does not match under an exact (non-wildcard) route", () => {
    expect(resolveRoute(landers, "/promo/winter")).toEqual({ kind: "not_found" });
    expect(resolveRoute(landers, "/promo/summer/x")).toEqual({ kind: "not_found" });
  });

  it("matches a wildcard route on the route itself and everything under it", () => {
    expect(ids(resolveRoute(landers, "/shop"))).toEqual(["shop"]);
    expect(ids(resolveRoute(landers, "/shop/shoes"))).toEqual(["shop"]);
    expect(ids(resolveRoute(landers, "/shop/shoes/red"))).toEqual(["shop"]);
  });

  it("prefers the longest wildcard route", () => {
    const r = resolveRoute(landers, "/shop/sale/today", "not_found");
    expect(r).toMatchObject({ kind: "pool", route: "/shop/sale" });
    expect(ids(r)).toEqual(["shop-sale"]);
    // Order in the blob does not matter.
    expect(ids(resolveRoute([...landers].reverse(), "/shop/sale/today"))).toEqual([
      "shop-sale",
    ]);
  });

  it("prefers an exact match over a wildcard above it", () => {
    const pool = [lander("wild", "/shop", true), lander("exact", "/shop/cart", false)];
    expect(ids(resolveRoute(pool, "/shop/cart"))).toEqual(["exact"]);
    expect(ids(resolveRoute(pool, "/shop/cart/2"))).toEqual(["wild"]);
  });

  it("only matches a wildcard on a whole segment", () => {
    expect(resolveRoute(landers, "/shopping")).toEqual({ kind: "not_found" });
    expect(resolveRoute(landers, "/shop-sale")).toEqual({ kind: "not_found" });
  });

  it("keeps every lander of a wildcard route in the pool", () => {
    const pool = [lander("a", "/shop", true), lander("b", "/shop", true)];
    expect(ids(resolveRoute(pool, "/shop/x"))).toEqual(["a", "b"]);
  });

  it("never treats the home route as a wildcard", () => {
    const pool = [lander("home", null, true)];
    expect(resolveRoute(pool, "/anything", "not_found")).toEqual({ kind: "not_found" });
  });

  it('reads a legacy "promo" route as "/promo"', () => {
    const pool = [lander("home", null), lander("legacy", "promo")];
    const r = resolveRoute(pool, "/promo");
    expect(r).toMatchObject({ kind: "pool", route: "/promo" });
    expect(ids(r)).toEqual(["legacy"]);
    expect(ids(resolveRoute(pool, "/"))).toEqual(["home"]);
  });

  it("reads a legacy wildcard route the same way", () => {
    const pool = [lander("legacy", "profile", true)];
    expect(ids(resolveRoute(pool, "/profile/oxy"))).toEqual(["legacy"]);
  });

  describe("unmatched paths", () => {
    it('"not_found" answers not_found', () => {
      expect(resolveRoute(landers, "/nope", "not_found")).toEqual({ kind: "not_found" });
    });

    it('"home" serves the home pool', () => {
      const r = resolveRoute(landers, "/nope", "home");
      expect(r).toMatchObject({ kind: "pool", route: null });
      expect(ids(r)).toEqual(["home-a", "home-b"]);
    });

    it('"redirect_home" answers redirect_home', () => {
      expect(resolveRoute(landers, "/nope", "redirect_home")).toEqual({
        kind: "redirect_home",
      });
    });

    it("an absent, null or unknown mode behaves as not_found", () => {
      for (const mode of [undefined, null, "", "everything"]) {
        expect(resolveRoute(landers, "/nope", mode)).toEqual({ kind: "not_found" });
      }
    });

    it("does not apply to a path that matches a route", () => {
      expect(ids(resolveRoute(landers, "/promo", "redirect_home"))).toEqual([
        "promo-a",
        "promo-b",
      ]);
    });
  });

  describe("a blob written before domain routes (no routeWildcard, no mode)", () => {
    const old = [lander("home", null), lander("promo", "promo")];

    it('serves "/" from the route-less landers', () => {
      expect(ids(resolveRoute(old, "/"))).toEqual(["home"]);
    });

    it("treats every route as an exact match", () => {
      expect(ids(resolveRoute(old, "/promo"))).toEqual(["promo"]);
      expect(resolveRoute(old, "/promo/x")).toEqual({ kind: "not_found" });
    });

    it("answers not_found for any other path", () => {
      expect(resolveRoute(old, "/other")).toEqual({ kind: "not_found" });
    });
  });

  describe("asset paths", () => {
    it("are not_found even when unmatched paths show the home page", () => {
      for (const path of ["/favicon.ico", "/robots.txt", "/images/a.png", "/_next/static/x"]) {
        expect(resolveRoute(landers, path, "home")).toEqual({ kind: "not_found" });
        expect(resolveRoute(landers, path, "redirect_home")).toEqual({ kind: "not_found" });
      }
    });

    it("are not_found even under a wildcard route", () => {
      expect(resolveRoute(landers, "/shop/logo.png", "home")).toEqual({ kind: "not_found" });
    });
  });
});
