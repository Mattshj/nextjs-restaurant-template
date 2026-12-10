import { getSessionCookie } from "better-auth/cookies";
import { NextResponse, type NextRequest } from "next/server";

import { STAFF_SIGN_IN_PATH } from "@/lib/auth/rules";

/**
 * Sends visitors without a staff session cookie from `/host` to the
 * staff sign-in page before anything renders. Only a shortcut: it can't tell a
 * valid session from a stale cookie, so staff pages and actions still
 * check the session themselves (`requireStaff` in lib/auth).
 */
export function proxy(request: NextRequest) {
  if (!getSessionCookie(request)) {
    return NextResponse.redirect(new URL(STAFF_SIGN_IN_PATH, request.url));
  }
  return NextResponse.next();
}

export const config = {
  matcher: "/host/:path*",
};
