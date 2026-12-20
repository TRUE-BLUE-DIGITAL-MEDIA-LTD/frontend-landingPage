// How a clicked lander anchor navigates.
//
// A domain can serve several landers ("/", "/promo", ...), and every one of
// them renders through the same page component. A client-side transition
// between two of them keeps that component mounted, so the new lander's
// mount-only wiring (CTA rewrite, tracker, quiz, signup and multi-step forms)
// and its inline scripts never run. A same-origin link to another page must
// therefore be a full document navigation.
//
// "router" keeps the historical router.push() for everything else: external
// URLs (Next hard-navigates them itself), in-page "#section" links and links
// back to the current page.
export type AnchorNavigation = "document" | "router";

export function anchorNavigation(
  href: string | null | undefined,
  currentHref: string,
): AnchorNavigation {
  let target: URL;
  let current: URL;
  try {
    current = new URL(currentHref);
    target = new URL(href ?? "", current);
  } catch {
    return "router";
  }
  if (target.protocol !== "http:" && target.protocol !== "https:") {
    return "router";
  }
  if (target.origin !== current.origin) return "router";
  // The query string can change which lander is served as much as the path.
  const samePage =
    stripTrailingSlash(target.pathname) === stripTrailingSlash(current.pathname) &&
    target.search === current.search;
  return samePage ? "router" : "document";
}

const stripTrailingSlash = (pathname: string) =>
  pathname.length > 1 ? pathname.replace(/\/+$/, "") || "/" : pathname;

/** Follows a clicked anchor with the navigation anchorNavigation chose. */
export function followAnchor(
  href: string,
  currentHref: string,
  nav: { assign: (href: string) => void; push: (href: string) => unknown },
): AnchorNavigation {
  const kind = anchorNavigation(href, currentHref);
  if (kind === "document") nav.assign(href);
  else nav.push(href);
  return kind;
}
