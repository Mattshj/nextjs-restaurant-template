import "server-only";

import { createHmac, randomBytes } from "node:crypto";

import { headers } from "next/headers";

/*
 * Identifies the client behind a request, for per-client limits such as
 * how many tables one guest can hold. Guests don't sign in to book, so the
 * client is their network address. Only a keyed hash of it is ever stored,
 * never the address itself.
 */

let fallbackSecret: string | undefined;

/**
 * The client's IP address. Production must sit behind a proxy that sets
 * `X-Forwarded-For` itself, as hosting platforms do; without one, `next
 * start` fills in the socket address, but only when the client didn't send
 * the header.
 */
export function clientIpFrom(requestHeaders: Headers): string {
  const forwarded = requestHeaders.get("x-forwarded-for")?.split(",")[0];
  return (
    forwarded?.trim() || requestHeaders.get("x-real-ip")?.trim() || "unknown"
  );
}

/**
 * The network a limit should apply to. An IPv4 address stands for itself.
 * An IPv6 host usually controls a whole /64, so a script could rotate
 * addresses within it; IPv6 addresses are grouped by their /64 prefix.
 *
 * @example clientNetwork("2001:db8:0:1::42") // "2001:db8:0:1::/64"
 */
export function clientNetwork(ip: string): string {
  const address = ip.split("%")[0].toLowerCase(); // drop any zone, e.g. "%eth0"
  const mappedIpv4 = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/.exec(address);
  if (mappedIpv4) return mappedIpv4[1];
  if (!address.includes(":")) return address;

  const [head, tail] = address.split("::");
  const headGroups = head ? head.split(":") : [];
  const tailGroups = tail ? tail.split(":") : [];
  const groups =
    tail === undefined
      ? headGroups
      : [
          ...headGroups,
          ...Array<string>(
            Math.max(0, 8 - headGroups.length - tailGroups.length),
          ).fill("0"),
          ...tailGroups,
        ];
  const prefix = groups
    .slice(0, 4)
    .map((group) => (parseInt(group, 16) || 0).toString(16));
  return `${prefix.join(":")}::/64`;
}

/**
 * A stable, pseudonymous key for a client network: an HMAC, so the key
 * can't be reversed to an address without the secret.
 */
export function clientKeyFor(ip: string, secret: string): string {
  return createHmac("sha256", secret)
    .update(clientNetwork(ip))
    .digest("base64url");
}

/**
 * The key for the client making the current request (a Server Action or
 * route handler).
 *
 * Set `CLIENT_KEY_SECRET` in deployed environments. Without it each server
 * process picks a random secret, so keys and therefore limits reset when it
 * restarts and differ between instances.
 */
export async function getClientKey(): Promise<string> {
  fallbackSecret ??= randomBytes(32).toString("hex");
  const secret = process.env.CLIENT_KEY_SECRET || fallbackSecret;
  return clientKeyFor(clientIpFrom(await headers()), secret);
}
