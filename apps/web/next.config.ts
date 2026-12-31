import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // A spreadsheet to import; the API has the same limit.
  experimental: { serverActions: { bodySizeLimit: "5mb" } },
};

export default nextConfig;
