import { beforeEach, describe, expect, it, vi } from "vitest";
import type { GetServerSidePropsContext } from "next";

const resolveMock = vi.hoisted(() => vi.fn());
vi.mock("../services/landerBlob", () => ({
  LANDER_VERSION_HEADER: "x-oxy-lander-version",
  ResolveLandingPageFromBlob: resolveMock,
}));

import {
  homeDestination,
  landerServerSideProps,
  pathFromParams,
} from "./lander-props";

function context(resolvedUrl: string) {
  const headers: Record<string, string> = {};
  const ctx = {
    req: { headers: { host: "bestdeals.com" }, cookies: {} },
    res: { setHeader: (name: string, value: string) => (headers[name] = value) },
    resolvedUrl,
  } as unknown as GetServerSidePropsContext;
  return { ctx, headers };
}

describe("homeDestination", () => {
  it("is the home route when there is no query string", () => {
    expect(homeDestination("/old-page")).toBe("/");
    expect(homeDestination("/old-page?")).toBe("/");
    expect(homeDestination(undefined)).toBe("/");
  });

  it("keeps the visitor's query string", () => {
    expect(homeDestination("/old?utm_source=fb&c=1")).toBe("/?utm_source=fb&c=1");
    expect(homeDestination("/old?next=/a?b=1")).toBe("/?next=/a?b=1");
  });

  it("is always a relative path on this domain", () => {
    for (const url of ["//evil.com/x?a=1", "/x?//evil.com", "https://evil.com/?a=1", "/x#frag"]) {
      const destination = homeDestination(url);
      expect(destination === "/" || destination.startsWith("/?")).toBe(true);
    }
  });
});

describe("pathFromParams", () => {
  it("rebuilds the request path from the catch-all segments", () => {
    expect(pathFromParams(["promo"])).toBe("/promo");
    expect(pathFromParams(["promo", "summer"])).toBe("/promo/summer");
    expect(pathFromParams("promo")).toBe("/promo");
    expect(pathFromParams(undefined)).toBe("/");
  });
});

describe("landerServerSideProps", () => {
  beforeEach(() => resolveMock.mockReset());

  it("asks for the request path and answers a missing route with notFound", async () => {
    resolveMock.mockResolvedValue({ resolution: { kind: "not_found" }, version: "v1" });
    const { ctx, headers } = context("/nope");
    expect(await landerServerSideProps(ctx, "/nope")).toEqual({ notFound: true });
    expect(resolveMock).toHaveBeenCalledWith(
      expect.objectContaining({ host: "bestdeals.com", path: "/nope" }),
    );
    // The publish check reads this header on any response.
    expect(headers["x-oxy-lander-version"]).toBe("v1");
  });

  it("redirects to the home route with a 302 and keeps the query string", async () => {
    resolveMock.mockResolvedValue({ resolution: { kind: "redirect_home" }, version: "v2" });
    const { ctx, headers } = context("/nope?utm_source=fb");
    expect(await landerServerSideProps(ctx, "/nope")).toEqual({
      redirect: { destination: "/?utm_source=fb", statusCode: 302 },
    });
    expect(headers["x-oxy-lander-version"]).toBe("v2");
  });

  it("renders the resolved lander as page props", async () => {
    resolveMock.mockResolvedValue({
      resolution: {
        kind: "page",
        landingPage: {
          id: "lp1",
          html: "<html><body><h1>Promo</h1></body></html>",
          language: "en",
          supportedLanguages: ["en"],
          primaryLanguage: "en",
          mainButton: "https://www.ds88trk.com/offer",
          domain: { name: "bestdeals.com" },
        },
      },
      version: null,
    });
    const { ctx, headers } = context("/promo");
    const result = (await landerServerSideProps(ctx, "/promo")) as {
      props: Record<string, any>;
    };
    expect(result.props.landingPage.id).toBe("lp1");
    expect(result.props.updatedHTML).toContain("<h1>Promo</h1>");
    expect(result.props.finalLanguage).toBe("en");
    expect(headers["x-oxy-lander-version"]).toBeUndefined();
  });
});
