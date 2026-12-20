/**
 * Domain routes: which landers answer a request path.
 *
 * A lander belongs to one route. The home route is stored as null; any other
 * route is canonically "/home" or "/promo/summer" (leading slash, no trailing
 * slash). Rows saved before routes were managed on the domain may hold a bare
 * "promo" — normalizeRoute reads those as "/promo".
 *
 * Mirrors the rules of servers/server-dashboard (lander-blob.builder.ts) and
 * the dashboard's domain "Routes" section; keep the three in step.
 */

export type UnmatchedPathMode = "home" | "not_found" | "redirect_home";

export interface RoutedLander {
  route: string | null;
  /** Absent on blobs written before domain routes: treated as exact match. */
  routeWildcard?: boolean | null;
}

export type RouteResolution<T> =
  /** `route` is the canonical route that matched; null is the home route. */
  | { kind: "pool"; route: string | null; landers: T[] }
  | { kind: "redirect_home" }
  | { kind: "not_found" };

/**
 * Canonical form of a stored route or a request path: "/a/b", or null for the
 * home route ("", "/", null). Tolerates a missing leading slash, trailing
 * slashes, doubled slashes and a query string or hash.
 */
export function normalizeRoute(value: string | null | undefined): string | null {
  if (typeof value !== "string") return null;
  const segments = value
    .split(/[?#]/)[0]
    .trim()
    .split("/")
    .filter((segment) => segment.length > 0);
  return segments.length === 0 ? null : `/${segments.join("/")}`;
}

/** Absent or unknown values keep the behaviour from before domain routes. */
export function normalizeUnmatchedPathMode(value: unknown): UnmatchedPathMode {
  return value === "home" || value === "redirect_home" ? value : "not_found";
}

/**
 * True for requests that are files, not pages (/favicon.ico, /robots.txt,
 * /images/a.png) and for Next's own namespace. These never resolve to a
 * lander, whatever the domain's unmatched-path setting is.
 */
export function isAssetPath(path: string | null | undefined): boolean {
  const normalized = normalizeRoute(path);
  if (!normalized) return false;
  const segments = normalized.split("/").filter(Boolean);
  if (segments[0] === "_next") return true;
  return /\.[A-Za-z0-9]+$/.test(segments[segments.length - 1]);
}

/**
 * Picks the pool of landers that answers `path`:
 *   "/"            -> the home pool (landers with no route)
 *   exact route    -> that route's landers
 *   wildcard route -> the LONGEST wildcard route R with path under R + "/"
 *   otherwise      -> unmatchedPathMode: home pool, redirect to "/", or 404
 *
 * Only chooses the pool. Percent, language and the weighted A/B pick are
 * applied to the pool afterwards (see pick-lander.ts).
 */
export function resolveRoute<T extends RoutedLander>(
  landers: T[],
  path: string | null | undefined,
  unmatchedPathMode?: unknown,
): RouteResolution<T> {
  const requested = normalizeRoute(path);
  const routed = landers.map((lander) => ({
    lander,
    route: normalizeRoute(lander.route),
  }));
  const homePool = () =>
    routed.filter((entry) => entry.route === null).map((entry) => entry.lander);

  if (requested === null) {
    return { kind: "pool", route: null, landers: homePool() };
  }
  if (isAssetPath(requested)) return { kind: "not_found" };

  const exact = routed.filter((entry) => entry.route === requested);
  if (exact.length > 0) {
    return {
      kind: "pool",
      route: requested,
      landers: exact.map((entry) => entry.lander),
    };
  }

  let wildcardRoute: string | null = null;
  for (const { lander, route } of routed) {
    if (route === null || lander.routeWildcard !== true) continue;
    if (!requested.startsWith(`${route}/`)) continue;
    if (wildcardRoute === null || route.length > wildcardRoute.length) {
      wildcardRoute = route;
    }
  }
  if (wildcardRoute !== null) {
    return {
      kind: "pool",
      route: wildcardRoute,
      // Every lander of the route joins the A/B pool, like an exact match.
      landers: routed
        .filter((entry) => entry.route === wildcardRoute)
        .map((entry) => entry.lander),
    };
  }

  const mode = normalizeUnmatchedPathMode(unmatchedPathMode);
  if (mode === "home") return { kind: "pool", route: null, landers: homePool() };
  if (mode === "redirect_home") return { kind: "redirect_home" };
  return { kind: "not_found" };
}
