import type { MetadataRoute } from "next";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: "*",
        allow: ["/", "/api/og/", "/api/badge"],
        disallow: [
          "/me",
          "/review",
          "/api/account",
          "/api/audit",
          "/api/cases",
          "/api/challenge",
          "/api/check",
          "/api/code-audit",
          "/api/drive",
          "/api/extension",
          "/api/ideas",
          "/api/lookup",
          "/api/mcp",
          "/api/next",
          "/api/participation",
          "/api/preflight",
          "/api/version",
        ],
      },
    ],
    sitemap: "https://pubbug.org/sitemap.xml",
    host: "https://pubbug.org",
  };
}
