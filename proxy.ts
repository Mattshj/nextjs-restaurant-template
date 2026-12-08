import { getSessionCookie } from "better-auth/cookies";
import { NextResponse, type NextRequest } from "next/server";

/**
 * Sends visitors without a staff session cookie from `/host` to the
 * sign-in page before anything renders. Only a shortcut: it can't tell a
 * valid session from a stale cookie, so staff pages and actions still
 * check the session themselves (`requireStaff` in lib/auth).
 */
export function proxy(request: NextRequest) {
  if (!getSessionCookie(request)) {
    return NextResponse.redirect(new URL("/sign-in", request.url));
  }
  return NextResponse.next();
}

export const config = {
  matcher: "/host/:path*",
};
