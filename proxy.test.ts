import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";

import { config, proxy } from "./proxy";

function requestTo(path: string, cookie?: string) {
  return new NextRequest(new URL(path, "https://hearthwick.example"), {
    headers: cookie ? { cookie } : {},
  });
}

const staffCookie = "better-auth.session_token=abc.def";
const guestCookie = "hw-guest.session_token=abc.def";

describe("proxy", () => {
  it("runs for the staff dashboard and guest accounts only", () => {
    expect(config.matcher).toEqual(["/host/:path*", "/account/:path*"]);
  });

  describe("on /host", () => {
    it("sends visitors without a session cookie to the staff sign-in page", () => {
      const response = proxy(requestTo("/host"));

      expect(response.status).toBe(307);
      expect(response.headers.get("location")).toBe(
        "https://hearthwick.example/staff/sign-in",
      );
    });

    it("doesn't take a guest's cookie for a staff session", () => {
      const response = proxy(requestTo("/host", guestCookie));

      expect(response.headers.get("location")).toBe(
        "https://hearthwick.example/staff/sign-in",
      );
    });

    it.each([
      ["over HTTP", staffCookie],
      ["over HTTPS", `__Secure-${staffCookie}`],
    ])("lets a request with a session cookie through (%s)", (_, cookie) => {
      const response = proxy(requestTo("/host", cookie));

      expect(response.headers.get("location")).toBeNull();
      // NextResponse.next() hands the request on to the page.
      expect(response.headers.get("x-middleware-next")).toBe("1");
    });
  });

  describe("on /account", () => {
    it.each([
      ["no cookie", undefined],
      ["only a staff cookie", staffCookie],
    ])("sends a visitor with %s to guest sign-in", (_, cookie) => {
      const response = proxy(requestTo("/account", cookie));

      expect(response.status).toBe(307);
      expect(response.headers.get("location")).toBe(
        "https://hearthwick.example/sign-in",
      );
    });

    it.each([
      ["over HTTP", guestCookie],
      ["over HTTPS", `__Secure-${guestCookie}`],
    ])("lets a request with a guest cookie through (%s)", (_, cookie) => {
      const response = proxy(requestTo("/account", cookie));

      expect(response.headers.get("location")).toBeNull();
      expect(response.headers.get("x-middleware-next")).toBe("1");
    });
  });
});
