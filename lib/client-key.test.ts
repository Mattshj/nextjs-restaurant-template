import { describe, expect, it } from "vitest";

import { clientIpFrom, clientKeyFor, clientNetwork } from "./client-key";

describe("clientIpFrom", () => {
  it("takes the first X-Forwarded-For address, the original client", () => {
    const headers = new Headers({
      "x-forwarded-for": " 203.0.113.7 , 10.0.0.2",
    });

    expect(clientIpFrom(headers)).toBe("203.0.113.7");
  });

  it("falls back to X-Real-IP, then to a shared unknown client", () => {
    expect(clientIpFrom(new Headers({ "x-real-ip": "203.0.113.9" }))).toBe(
      "203.0.113.9",
    );
    expect(clientIpFrom(new Headers())).toBe("unknown");
  });
});

describe("clientNetwork", () => {
  it("keeps an IPv4 address as it is, including one mapped into IPv6", () => {
    expect(clientNetwork("203.0.113.7")).toBe("203.0.113.7");
    expect(clientNetwork("::ffff:203.0.113.7")).toBe("203.0.113.7");
  });

  it.each([
    ["2001:db8:0:1::42", "2001:db8:0:1::/64"],
    ["2001:0DB8:0000:0001:aaaa:bbbb:cccc:dddd", "2001:db8:0:1::/64"],
    ["2001:db8::1", "2001:db8:0:0::/64"],
    ["fe80::1%eth0", "fe80:0:0:0::/64"],
    ["::1", "0:0:0:0::/64"],
  ])("groups IPv6 %s into its /64, %s", (ip, network) => {
    expect(clientNetwork(ip)).toBe(network);
  });
});

describe("clientKeyFor", () => {
  it("gives every address in one IPv6 /64 the same key", () => {
    expect(clientKeyFor("2001:db8:0:1::1", "secret")).toBe(
      clientKeyFor("2001:db8:0:1:ffff::2", "secret"),
    );
    expect(clientKeyFor("2001:db8:0:1::1", "secret")).not.toBe(
      clientKeyFor("2001:db8:0:2::1", "secret"),
    );
  });

  it("depends on the secret and never contains the address", () => {
    const key = clientKeyFor("203.0.113.7", "secret");

    expect(key).not.toContain("203.0.113");
    expect(key).not.toBe(clientKeyFor("203.0.113.7", "other secret"));
    expect(key).toBe(clientKeyFor("203.0.113.7", "secret"));
  });
});
