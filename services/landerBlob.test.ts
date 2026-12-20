import { describe, it } from "vitest";
import assert from "node:assert/strict";
import {
  LANDER_VERSION_HEADER,
  pickFromBlob,
  readLanderBlob,
  readLanderBlobFromDevApi,
  resolveFromBlob,
  shouldUseDevApi,
} from "./landerBlob";
import { LANDER_API_DEV_ORIGIN } from "./lander-api";

const lander = (over: Partial<any> = {}) => ({
  id: "l1", percent: 100, route: null, language: "en", primaryLanguage: "en",
  supportedLanguages: ["en"], translations: null, html: "<h1>hi</h1>", directLink: null,
  backgroundImage: null, description: "D", mainButton: "https://m", title: "T", icon: null,
  backOffer: null, secondOffer: null, ...over,
});
const blob = (landers = [lander()]) => ({
  version: "v1",
  domain: { id: "d1", name: "example.com", googleAnalyticsId: "G-1" },
  landers,
});

describe("landerBlob", () => {
  it("exports the version header name", () => {
    assert.equal(LANDER_VERSION_HEADER, "x-oxy-lander-version");
  });

  it("readLanderBlob returns the parsed json from store 'landers' key 'domain'", async () => {
    const calls: any[] = [];
    const getStoreImpl = (name: string) => {
      calls.push(name);
      return { get: async (key: string, opts: any) => { calls.push(key, opts); return blob(); } };
    };
    const out = await readLanderBlob(getStoreImpl as any);
    assert.deepEqual(out, blob());
    assert.deepEqual(calls, ["landers", "domain", { type: "json" }]);
  });

  it("readLanderBlob returns null when the store has no blob", async () => {
    const getStoreImpl = () => ({ get: async () => null });
    assert.equal(await readLanderBlob(getStoreImpl as any), null);
  });

  it("pickFromBlob returns the winner merged with the domain, same shape as the old service", () => {
    const out = pickFromBlob(blob(), { host: "example.com", language: "en" });
    assert.equal(out.id, "l1");
    assert.equal(out.html, "<h1>hi</h1>");
    assert.deepEqual(out.domain, { id: "d1", name: "example.com", googleAnalyticsId: "G-1" });
  });

  it("pickFromBlob honours route and percent via pickLander", () => {
    const b = blob([lander({ id: "home" }), lander({ id: "promo", route: "promo" })]);
    assert.equal(pickFromBlob(b, { host: "example.com", language: "en", route: "promo" }).id, "promo");
    assert.equal(pickFromBlob(b, { host: "example.com", language: "en" }).id, "home");
  });

  it("pickFromBlob returns only the domain when there is no blob or no eligible lander", () => {
    const none = pickFromBlob(null, { host: "example.com", language: "en" });
    assert.deepEqual(none, { domain: { name: "example.com" } });
    const zero = pickFromBlob(blob([lander({ percent: 0 })]), { host: "example.com", language: "en" });
    assert.equal(zero.id, undefined);
    assert.equal(zero.domain.name, "example.com");
  });
});

describe("resolveFromBlob", () => {
  const at = (path: string | undefined, b: any, random = () => 0.5) =>
    resolveFromBlob(b, { host: "example.com", language: "en", path }, random);
  const routed = (mode?: string) => {
    const b: any = blob([
      lander({ id: "home", routeWildcard: false }),
      lander({ id: "promo", route: "/promo", routeWildcard: false }),
      lander({ id: "shop", route: "/shop", routeWildcard: true }),
      lander({ id: "shop-sale", route: "/shop/sale", routeWildcard: true }),
    ]);
    if (mode) b.domain.unmatchedPathMode = mode;
    return b;
  };
  const pageId = (r: ReturnType<typeof resolveFromBlob>) =>
    r.kind === "page" ? r.landingPage.id : r.kind;

  it("serves the home pool on / merged with the domain", () => {
    const r = at("/", routed("not_found"));
    assert.equal(r.kind, "page");
    assert.equal(pageId(r), "home");
    assert.equal(r.kind === "page" && r.landingPage.domain.name, "example.com");
    assert.equal(pageId(at(undefined, routed())), "home");
  });

  it("serves exact and longest-wildcard routes", () => {
    assert.equal(pageId(at("/promo", routed())), "promo");
    assert.equal(pageId(at("/shop/shoes", routed())), "shop");
    assert.equal(pageId(at("/shop/sale/today", routed())), "shop-sale");
  });

  it("applies each unmatched-path mode", () => {
    assert.deepEqual(at("/nope", routed("not_found")), { kind: "not_found" });
    assert.deepEqual(at("/nope", routed("redirect_home")), { kind: "redirect_home" });
    assert.equal(pageId(at("/nope", routed("home"))), "home");
  });

  it("an old blob (no routeWildcard, no unmatchedPathMode) behaves as before", () => {
    const old = blob([lander({ id: "home" }), lander({ id: "promo", route: "promo" })]);
    assert.equal(pageId(at("/", old)), "home");
    assert.equal(pageId(at("/promo", old)), "promo");
    assert.deepEqual(at("/promo/x", old), { kind: "not_found" });
    assert.deepEqual(at("/other", old), { kind: "not_found" });
  });

  it("never serves a lander for an asset path", () => {
    assert.deepEqual(at("/favicon.ico", routed("home")), { kind: "not_found" });
    assert.deepEqual(at("/shop/logo.png", routed("home")), { kind: "not_found" });
  });

  it("keeps percent, language and the weighted pick inside the chosen pool", () => {
    const b = blob([
      lander({ id: "home" }),
      lander({ id: "off", route: "/promo", percent: 0 }),
      lander({ id: "a", route: "/promo", percent: 25 }),
      lander({ id: "b", route: "/promo", percent: 75 }),
      lander({ id: "de", route: "/promo", percent: 100, supportedLanguages: ["de"] }),
    ]);
    assert.equal(pageId(at("/promo", b, () => 0.1)), "a");
    assert.equal(pageId(at("/promo", b, () => 0.9)), "b");
    const de = resolveFromBlob(b, { host: "example.com", language: "de", path: "/promo" });
    assert.equal(pageId(de), "de");
  });

  it("a matched route with no eligible lander is a page with only the domain", () => {
    const b = blob([lander({ id: "off", route: "/promo", percent: 0 })]);
    const r = at("/promo", b);
    assert.equal(r.kind, "page");
    assert.equal(pageId(r), undefined);
    assert.equal(r.kind === "page" && r.landingPage.domain.name, "example.com");
  });

  it("without a blob: / is a page with only the host, other paths are not found", () => {
    assert.deepEqual(at("/", null), {
      kind: "page",
      landingPage: { domain: { name: "example.com" } },
    });
    assert.deepEqual(at("/promo", null), { kind: "not_found" });
  });
});

describe("shouldUseDevApi", () => {
  it("asks the local lander API in development without blob credentials", () => {
    assert.equal(shouldUseDevApi({ NEXT_PUBLIC_NODE_ENV: "development" } as any), true);
  });

  it("uses the real blob in development when site id + token are set", () => {
    assert.equal(
      shouldUseDevApi({
        NEXT_PUBLIC_NODE_ENV: "development",
        NETLIFY_SITE_ID: "s",
        NETLIFY_BLOBS_TOKEN: "t",
      } as any),
      false,
    );
  });

  it("never takes the dev path outside development", () => {
    assert.equal(shouldUseDevApi({ NEXT_PUBLIC_NODE_ENV: "production" } as any), false);
    assert.equal(shouldUseDevApi({} as any), false);
  });
});

describe("readLanderBlobFromDevApi", () => {
  it("fetches the blob for the host from the local lander API", async () => {
    const urls: string[] = [];
    const fetchImpl = (async (url: string) => {
      urls.push(url);
      return new Response(JSON.stringify(blob()));
    }) as unknown as typeof fetch;
    assert.deepEqual(await readLanderBlobFromDevApi("localhost:8181", fetchImpl), blob());
    assert.deepEqual(urls, [
      `${LANDER_API_DEV_ORIGIN}/dev/lander-blob?host=localhost%3A8181`,
    ]);
  });

  it("returns null when the dev database has no landers for the host", async () => {
    const fetchImpl = (async () => new Response("null")) as unknown as typeof fetch;
    assert.equal(await readLanderBlobFromDevApi("nope", fetchImpl), null);
  });

  it("explains how to start the API when it is down or the route is disabled", async () => {
    const down = (async () => {
      throw new Error("ECONNREFUSED");
    }) as unknown as typeof fetch;
    await assert.rejects(readLanderBlobFromDevApi("h", down), /DEV_LANDER_BLOB=1/);
    const disabled = (async () => new Response("{}", { status: 404 })) as unknown as typeof fetch;
    await assert.rejects(readLanderBlobFromDevApi("h", disabled), /answered 404/);
  });

  it("reports an unknown domain the way the old dev path did", async () => {
    const unknown = (async () =>
      new Response(JSON.stringify({ success: false, errors: ["DOMAIN_UNKNOWN"] }), {
        status: 404,
      })) as unknown as typeof fetch;
    await assert.rejects(readLanderBlobFromDevApi("h", unknown), /doesn't exist in our system/);
  });
});
