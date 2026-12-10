import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";

import { proxy } from "./proxy";

function requestTo(path: string, cookie?: string) {
  return new NextRequest(new URL(path, "https://hearthwick.example"), {
    headers: cookie ? { cookie } : {},
  });
}

describe("proxy", () => {
  it("sends visitors without a session cookie to the staff sign-in page", () => {
    const response = proxy(requestTo("/host"));

    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe(
      "https://hearthwick.example/staff/sign-in",
    );
  });

  it.each([
    ["over HTTP", "better-auth.session_token=abc.def"],
    ["over HTTPS", "__Secure-better-auth.session_token=abc.def"],
  ])("lets a request with a session cookie through (%s)", (_, cookie) => {
    const response = proxy(requestTo("/host", cookie));

    expect(response.headers.get("location")).toBeNull();
    // NextResponse.next() hands the request on to the page.
    expect(response.headers.get("x-middleware-next")).toBe("1");
  });
});
