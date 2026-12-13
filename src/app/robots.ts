export default function robots() {
  return {
    rules: { userAgent: "*", allow: "/", disallow: ["/me", "/api/account"] },
    sitemap: "https://pubbug.org/sitemap.xml",
  };
}
