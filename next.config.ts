import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  async redirects() {
    return [
      {
        source: "/:path*",
        has: [{ type: "host", value: "www\\.pubbug\\.org" }],
        destination: "https://pubbug.org/:path*",
        permanent: true,
      },
    ];
  },
  async rewrites() {
    return [
      {
        source: "/paper/:paperId([^/]+)\\.json",
        destination: "/api/paper-record/:paperId",
      },
      {
        source: "/paper/:paperId([^/]+)/agent.txt",
        destination: "/api/paper-record/:paperId?format=txt",
      },
    ];
  },
  images: {
    unoptimized: true,
  },
};

export default nextConfig;
