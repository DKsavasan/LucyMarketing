import { routes } from "./routes.ts";

/** Set by proxy.ts so the app layout knows which page it is wrapping. */
export const PATHNAME_HEADER = "x-mo-pathname";

const under = (path: string, base: string) => path === base || path.startsWith(`${base}/`);
const APP = [routes.onboarding, routes.results, routes.campaigns, routes.ads, routes.brand, routes.connections, routes.learning, routes.settings, routes.demo, routes.admin];

export const isAppPath = (path: string): boolean => APP.some((base) => under(path, base));
export const isAuthPage = (path: string): boolean => path === routes.signIn || path === routes.signUp;

export const isOnboarding = (path: string): boolean => under(path, routes.onboarding);

/** Pages that make sense before a brand exists. Everything else starts with onboarding. */
export const worksWithoutBrand = (path: string): boolean => [routes.onboarding, routes.connections, routes.settings, routes.demo, routes.admin].some((base) => under(path, base));

/** Only addresses inside this app: a full link, "//host" or a backslash trick falls back to the results page. */
export function safeNext(next: string | null | undefined): string {
  if (!next || !next.startsWith("/") || /^\/[/\\]/.test(next) || /[\\\x00-\x1f]/.test(next)) return routes.results;
  const url = new URL(next, "http://app.invalid");
  return url.origin === "http://app.invalid" && !isAuthPage(url.pathname) ? url.pathname + url.search : routes.results;
}
export const signInFor = (path: string): string => (safeNext(path) === routes.results ? routes.signIn : `${routes.signIn}?next=${encodeURIComponent(safeNext(path))}`);
