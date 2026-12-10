/**
 * An absolute link to `path` on the site. Resolves against the site's
 * folder, so a site that lives in a sub-path keeps it.
 *
 * @param path - relative, without a leading slash; `"."` for the home page.
 */
export function siteLink(siteUrl: URL, path: string): string {
  const base = siteUrl.href.endsWith("/") ? siteUrl.href : `${siteUrl.href}/`;
  return new URL(path, base).href;
}
