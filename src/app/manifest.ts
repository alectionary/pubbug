import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "PubBug · Preprints with open checks",
    short_name: "PubBug",
    description:
      "Publish versioned preprints with open calculations and optional AI review.",
    start_url: "/",
    display: "standalone",
    background_color: "#ffffff",
    theme_color: "#2f5cf0",
    icons: [
      {
        src: "/icon.svg",
        sizes: "any",
        type: "image/svg+xml",
      },
      {
        src: "/icon-512.png",
        sizes: "512x512",
        type: "image/png",
      },
    ],
  };
}
