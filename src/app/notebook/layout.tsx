import { JsonLd } from "@/components/JsonLd";
import {
  breadcrumbJsonLd,
  buildMetadata,
  webApplicationJsonLd,
} from "@/lib/seo";

export const metadata = buildMetadata({
  title: "Check Your Manuscript Privately with AI Before Submission",
  description:
    "Run a private AI pre-submission audit backed by deterministic math verification. Bring your own API key, local CLI, or Ollama so your draft never touches PubBug servers, or use zero-retention PubBug Credits.",
  path: "/notebook",
  ogImage: {
    url: "/api/og/page-notebook",
    width: 1200,
    height: 630,
    type: "image/png",
    alt: "Private AI Pre-Submission Manuscript Checker on PubBug",
  },
});

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <JsonLd
        data={[
          webApplicationJsonLd({
            name: "PubBug Private AI Manuscript Checker",
            description:
              "Private AI pre-submission manuscript verification with deterministic math replay via your own API key, local CLI, or zero-retention PubBug Credits.",
            path: "/notebook",
          }),
          breadcrumbJsonLd([
            { name: "PubBug", path: "/" },
            { name: "Manuscript notebook", path: "/notebook" },
          ]),
        ]}
      />
      {children}
    </>
  );
}
