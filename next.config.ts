import type { NextConfig } from "next";

const nonIndexedRoutes = [
  "/api/account",
  "/api/agent",
  "/api/agent/:path*",
  "/api/audit",
  "/api/audit-source",
  "/api/authorship",
  "/api/cases",
  "/api/cases/:path*",
  "/api/challenge",
  "/api/changes",
  "/api/check",
  "/api/checks",
  "/api/citations/:path*",
  "/api/code-audit",
  "/api/community",
  "/api/compute",
  "/api/compute/:path*",
  "/api/dataset",
  "/api/drive",
  "/api/extension",
  "/api/graph",
  "/api/home-data",
  "/api/ideas",
  "/api/ideas/:path*",
  "/api/library",
  "/api/lookup",
  "/api/manifest",
  "/api/mcp",
  "/api/missions",
  "/api/missions/:path*",
  "/api/monitoring",
  "/api/next",
  "/api/panel-v1/:path*",
  "/api/paper-record/:path*",
  "/api/paper-record-txt/:path*",
  "/api/participation",
  "/api/patterns",
  "/api/pcves",
  "/api/preflight",
  "/api/private-reply",
  "/api/scans",
  "/api/second-reading/:path*",
  "/api/source-status",
  "/api/v1/:path*",
  "/api/validate/:path*",
  "/api/version",
  "/library-sitemap.xml",
  "/library-maps/:path*",
];

const cachedAssetRoutes = [
  "/films/:path*",
  "/proof/:path*",
  "/og.jpg",
  "/standard/:path*",
  "/image-audits/:path*",
];

const nextConfig: NextConfig = {
  output: "standalone",
  outputFileTracingExcludes: {
    "*": ["./GOALS.md", "./PRINCIPLES.md"],
  },
  cacheMaxMemorySize: 4 * 1024 * 1024,
  poweredByHeader: false,
  experimental: { cpus: 2 },
  async redirects() {
    return [
      { source: "/try", destination: "/cases/PB-003", permanent: true },
      { source: "/alternatives/pubpeer", destination: "/pubpeer-alternatives", permanent: true },
      { source: "/vs/pubpeer", destination: "/compare/pubpeer", permanent: true },
      { source: "/pubbug-vs-pubpeer", destination: "/compare/pubpeer", permanent: true },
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
        source: "/paper/:paperId(.+)\\.json",
        destination: "/api/paper-record/:paperId",
      },
      {
        source: "/paper/:paperId(.+)/agent.txt",
        destination: "/api/paper-record-txt/:paperId",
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
              '<https://pubbug.org/.well-known/ai-catalog.json>; rel="service-desc"; type="application/ai-catalog+json", <https://pubbug.org/agent>; rel="describedby"; type="text/plain", <https://pubbug.org/api/mcp>; rel="service"; title="PubBug MCP", <https://pubbug.org/.well-known/agent-card.json>; rel="agent-card"; type="application/json"',
          },
        ],
      },
      {
        source: "/fonts/:path*",
        headers: [
          {
            key: "Cache-Control",
            value: "public, max-age=31536000, immutable",
          },
        ],
      },
      ...cachedAssetRoutes.map((source) => ({
        source,
        headers: [
          {
            key: "Cache-Control",
            value: "public, max-age=86400, stale-while-revalidate=604800",
          },
        ],
      })),
      ...nonIndexedRoutes.map((source) => ({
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
