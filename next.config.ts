import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  serverExternalPackages: ["@coinbase/cdp-sdk", "node:sqlite"],
};

export default nextConfig;
