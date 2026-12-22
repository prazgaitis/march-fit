/** Only follow a return address that stays on this site. */
export function safeReturnPath(value: string | null | undefined): string {
  if (!value || !/^\/(?![/\\])/.test(value) || /[\t\n\r]/.test(value)) return "/";
  return value;
}

/** Sign-in or sign-up link that remembers where to go afterwards. */
export function authHref(page: "/sign-in" | "/sign-up", returnPath?: string | null): string {
  const path = safeReturnPath(returnPath);
  return path === "/" ? page : `${page}?redirect_url=${encodeURIComponent(path)}`;
}
