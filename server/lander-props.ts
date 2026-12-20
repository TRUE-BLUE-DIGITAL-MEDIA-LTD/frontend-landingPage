import { JSDOM } from "jsdom";
import type { GetServerSidePropsContext, GetServerSidePropsResult } from "next";
import type { Language } from "../interfaces";
import { landerApiOrigin } from "../services/lander-api";
import {
  LANDER_VERSION_HEADER,
  ResolveLandingPageFromBlob,
} from "../services/landerBlob";
import {
  countryCodeFromNetlifyHeader,
  countryFromNetlifyHeader,
  NETLIFY_GEO_HEADER,
} from "./geo";

/**
 * getServerSideProps shared by pages/index.tsx ("/") and pages/[...path].tsx
 * (every other path). `path` is the request path; the domain's routes decide
 * which lander answers it, or that it redirects home or is a 404.
 */
export async function landerServerSideProps(
  ctx: GetServerSidePropsContext,
  path: string,
): Promise<GetServerSidePropsResult<Record<string, unknown>>> {
  let host = ctx.req.headers.host;
  // Country comes from Netlify's geo header — no network call, no stall.
  // Analytics keeps its historical default when the header is absent.
  const country =
    countryFromNetlifyHeader(ctx.req.headers[NETLIFY_GEO_HEADER]) ??
    "United States";
  const countryCode =
    countryCodeFromNetlifyHeader(ctx.req.headers[NETLIFY_GEO_HEADER]) ?? null;

  if (process.env.NEXT_PUBLIC_NODE_ENV === "development") {
    host = "localhost:8181";
  } else {
    host = ctx.req.headers.host;
  }
  const acceptLanguage = ctx.req.headers["accept-language"];
  // Initial language guess from Accept-Language; refined below once we know
  // which languages the matched lander actually supports.
  const initialGuess = ((acceptLanguage ?? "en")
    .split(",")[0]
    ?.split(";")[0]
    ?.split("-")[0]
    ?.toLowerCase() || "en") as Language;

  try {
    const { resolution, version } = await ResolveLandingPageFromBlob({
      host,
      language: initialGuess,
      path,
    });
    // Lets the dashboard verify a publish reached this site (see lander-publish).
    if (version) ctx.res.setHeader(LANDER_VERSION_HEADER, version);

    if (resolution.kind === "not_found") return { notFound: true };
    if (resolution.kind === "redirect_home") {
      return {
        redirect: {
          destination: homeDestination(ctx.resolvedUrl),
          statusCode: 302,
        },
      };
    }
    const landingPage = resolution.landingPage;

    const { pickLanguage } = await import("./render/pick-language");
    const supported = (
      landingPage.supportedLanguages?.length
        ? landingPage.supportedLanguages
        : [landingPage.language]
    ) as Language[];
    const primary = (landingPage.primaryLanguage ??
      landingPage.language) as Language;
    const finalLanguage = pickLanguage(acceptLanguage, supported, primary);

    // View recording (and the visitor cookie) moved to the client beacon —
    // see servers/lander-api (POST /v1/view). The render path never writes to the DB.

    const dom = new JSDOM(landingPage.html);

    const { stripParityScripts } =
      await import("./render/strip-parity-scripts");
    stripParityScripts(dom.window.document, host);

    // NEW: i18n substitution
    const { applyI18nSubstitution } =
      await import("./render/substitute-i18n");
    applyI18nSubstitution(
      dom.window.document,
      landingPage.translations ?? null,
      finalLanguage,
      primary,
    );

    const { stampMultipleFormMeta } =
      await import("./render/stamp-multiple-form");
    stampMultipleFormMeta(dom.window.document, {
      landingPageId: landingPage.id,
      fallbackLink: landingPage.mainButton ?? "",
      apiOrigin: landerApiOrigin(host ?? ""),
      countryCode: countryCode ?? "",
    });

    // Serialize ONCE at the end
    const updatedHTML: string = dom.serialize();

    return {
      props: {
        updatedHTML: updatedHTML ?? null,
        landingPage: landingPage ?? null,
        country,
        countryCode,
        // The cookie the lander used to set for returning-visitor analytics;
        // HttpOnly, so it is handed to the page here (see resolveVisitor).
        legacyVisitorId: /^[0-9a-f-]{36}$/i.test(ctx.req.cookies?.oxy_vid ?? "")
          ? ctx.req.cookies.oxy_vid
          : null,
        finalLanguage,
      },
    };
  } catch (error) {
    console.error(error);
    return {
      props: {
        errorMessage: error.message,
      },
    };
  }
}

/**
 * "/" plus the visitor's query string, so campaign parameters survive the
 * redirect. Always relative, whatever the request URL looks like.
 */
export function homeDestination(resolvedUrl: string | null | undefined): string {
  const url = (resolvedUrl ?? "").split("#")[0];
  const mark = url.indexOf("?");
  const query = mark === -1 ? "" : url.slice(mark + 1);
  return query ? `/?${query}` : "/";
}

/** The request path of the catch-all page, from its `path` param. */
export function pathFromParams(
  segments: string | string[] | undefined,
): string {
  const list = Array.isArray(segments) ? segments : [segments ?? ""];
  return `/${list.join("/")}`;
}
