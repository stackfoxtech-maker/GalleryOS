import type { NextConfig } from "next";
import { PLAYER_HOSTS } from "./lib/links";

// §20.7: only the listed players may be framed here, and nobody may frame us (click hijacking).
// shortcut: no script-src yet; add it with nonces, which need every page to be rendered for each visit.
const policy = ["object-src 'none'", "base-uri 'self'", "frame-ancestors 'none'", `frame-src ${PLAYER_HOSTS.map((h) => `https://${h}`).join(" ")}`].join("; ");

const nextConfig: NextConfig = {
  // A spreadsheet to import; the API has the same limit.
  experimental: { serverActions: { bodySizeLimit: "5mb" } },
  headers: async () => [{ source: "/:path*", headers: [{ key: "Content-Security-Policy", value: policy }] }],
};

export default nextConfig;
