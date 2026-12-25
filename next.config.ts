import type { NextConfig } from "next";

const nonIndexedApiRoutes = [
  "/api/account",
  "/api/agent",
  "/api/agent/:path*",
  "/api/audit",
  "/api/cases",
  "/api/cases/:path*",
  "/api/challenge",
  "/api/check",
  "/api/checks",
  "/api/citations/:path*",
  "/api/code-audit",
  "/api/community",
  "/api/dataset",
  "/api/drive",
  "/api/extension",
  "/api/ideas",
  "/api/ideas/:path*",
  "/api/lookup",
  "/api/mcp",
  "/api/missions",
  "/api/missions/:path*",
  "/api/next",
  "/api/participation",
  "/api/pcves",
  "/api/preflight",
  "/api/private-audit",
  "/api/scans",
  "/api/version",
];

const nextConfig: NextConfig = {
  output: "standalone",
  experimental: { cpus: 2 },
  async redirects() {
    return [
      { source: "/try", destination: "/cases/PB-003", permanent: true },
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
      { source: "/@bunsen", destination: "/contributors/bunsen" },
      { source: "/@:handle", destination: "/people/:handle" },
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
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
          {
            key: "Permissions-Policy",
            value: "camera=(), microphone=(), geolocation=()",
          },
        ],
      },
      {
        source: "/",
        headers: [
          {
            key: "Link",
            value:
              '<https://pubbug.org/agent>; rel="describedby"; type="text/plain", <https://pubbug.org/api/mcp>; rel="service"; title="PubBug MCP", <https://pubbug.org/.well-known/agent-card.json>; rel="agent-card"; type="application/json"',
          },
        ],
      },
      ...nonIndexedApiRoutes.map((source) => ({
        source,
        headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow" }],
      })),
    ];
  },
  images: {
    unoptimized: true,
  },
};

export default nextConfig;
