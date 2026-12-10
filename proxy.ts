import { getSessionCookie } from "better-auth/cookies";
import { NextResponse, type NextRequest } from "next/server";

import { GUEST_COOKIE_PREFIX, GUEST_SIGN_IN_PATH } from "@/lib/accounts/rules";
import { STAFF_SIGN_IN_PATH } from "@/lib/auth/rules";

/**
 * Sends visitors without a session cookie to the right sign-in page before
 * anything renders: from `/host` to staff sign-in, from `/account` to
 * guest sign-in. Each area only accepts its own cookie. Only a shortcut:
 * it can't tell a valid session from a stale cookie, so pages and actions
 * still check the session themselves (`requireStaff` in lib/auth,
 * `requireGuest` in lib/accounts).
 */
export function proxy(request: NextRequest) {
  if (request.nextUrl.pathname.startsWith("/account")) {
    if (!getSessionCookie(request, { cookiePrefix: GUEST_COOKIE_PREFIX })) {
      return NextResponse.redirect(new URL(GUEST_SIGN_IN_PATH, request.url));
    }
    return NextResponse.next();
  }
  if (!getSessionCookie(request)) {
    return NextResponse.redirect(new URL(STAFF_SIGN_IN_PATH, request.url));
  }
  return NextResponse.next();
}

export const config = {
  matcher: ["/host/:path*", "/account/:path*"],
};
