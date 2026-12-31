import { lookup as systemLookup, type LookupAddress } from "node:dns";
import { request } from "node:https";
import { BlockList, isIP, type LookupFunction } from "node:net";

/** §24.13: the server only opens public web addresses, whatever somebody pastes. */
export class BlockedAddress extends Error {}

const PRIVATE4 = new BlockList();
for (const [net, bits] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.0.2.0", 24], ["192.88.99.0", 24],
  ["192.168.0.0", 16], ["198.18.0.0", 15], ["198.51.100.0", 24], ["203.0.113.0", 24], ["224.0.0.0", 4], ["240.0.0.0", 4],
] as const) PRIVATE4.addSubnet(net, bits);
/** Global IPv6 is 2000::/3; Teredo, documentation and 6to4 addresses in it can lead back inside. */
const GLOBAL6 = new BlockList();
GLOBAL6.addSubnet("2000::", 3, "ipv6");
const TUNNEL6 = new BlockList();
for (const [net, bits] of [["2001::", 23], ["2001:db8::", 32], ["2002::", 16], ["3fff::", 20]] as const) TUNNEL6.addSubnet(net, bits, "ipv6");

export function isPublic(address: string): boolean {
  const family = isIP(address);
  if (family === 4) return !PRIVATE4.check(address);
  return family === 6 && GLOBAL6.check(address, "ipv6") && !TUNNEL6.check(address, "ipv6");
}

/** Checks the very addresses the connection then uses, so a name that changes its answer in between gains nothing. */
export const publicLookup: LookupFunction = (hostname, options, callback) => {
  systemLookup(hostname, { ...options, all: true }, (error, found) => {
    if (error) return callback(error, "", 0);
    const list = found as LookupAddress[];
    if (!list.length || !list.every((a) => isPublic(a.address))) return callback(new BlockedAddress(hostname), "", 0);
    if ((options as { all?: boolean }).all) return (callback as unknown as (e: null, all: LookupAddress[]) => void)(null, list);
    callback(null, list[0]!.address, list[0]!.family);
  });
};

const TIMEOUT = 6000;
const REDIRECTS = 4;

/** What a public https address answers after redirects. The page itself is not read. */
export async function statusOf(address: string): Promise<number> {
  const deadline = AbortSignal.timeout(TIMEOUT);
  let url = new URL(address);
  for (let hop = 0; ; hop++) {
    const host = url.hostname.replace(/^\[|\]$/g, "");
    if (url.protocol !== "https:" || url.port || url.username || url.password || (isIP(host) && !isPublic(host))) throw new BlockedAddress(url.host);
    const { status, location } = await open(url, deadline);
    if (status < 300 || status > 399 || !location) return status;
    if (hop === REDIRECTS) return 508;
    url = new URL(location, url);
  }
}

function open(url: URL, signal: AbortSignal): Promise<{ status: number; location?: string }> {
  return new Promise((resolve, reject) => {
    const req = request(url, { lookup: publicLookup, signal, agent: false, headers: { "user-agent": "Mozilla/5.0 (compatible; link-check)", accept: "text/html,application/json" } }, (res) => {
      resolve({ status: res.statusCode ?? 0, location: res.headers.location });
      res.on("error", () => undefined).destroy();
    });
    req.on("error", reject).end();
  });
}
