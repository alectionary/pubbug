import type { Metadata } from "next";

export const SITE_URL = "https://pubbug.org";
export const SITE_NAME = "PubBug";

export const DEFAULT_OG_IMAGE = {
  url: "/og.jpg?v=6afe6ab9",
  width: 1200,
  height: 630,
  type: "image/jpeg",
  alt: "PubBug: audit published calculations and share reproducible scientific evidence.",
} as const;

export function truncateText(text: string, maxLength: number): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= maxLength) return clean;
  const slice = clean.slice(0, Math.max(0, maxLength - 1));
  const lastSpace = slice.lastIndexOf(" ");
  const cut = lastSpace > maxLength * 0.6 ? slice.slice(0, lastSpace) : slice;
  return cut.replace(/[.,;:\-–—\s]+$/, "") + "…";
}

export function absoluteUrl(path: string): string {
  if (/^https?:\/\//i.test(path)) return path;
  return SITE_URL + (path.startsWith("/") ? path : "/" + path);
}

type OgImageInput = {
  url: string;
  alt?: string | undefined;
  width?: number | undefined;
  height?: number | undefined;
  type?: string | undefined;
};

type PageMetaInput = {
  title: string;
  absoluteTitle?: boolean | undefined;
  description: string;
  path: string;
  canonical?: string | undefined;
  ogTitle?: string | undefined;
  ogDescription?: string | undefined;
  ogType?: "website" | "article" | "profile" | undefined;
  ogImage?: string | OgImageInput | undefined;
  robots?: Metadata["robots"] | undefined;
  keywords?: string[] | undefined;
};

export function buildMetadata(input: PageMetaInput): Metadata {
  const description = truncateText(input.description, 160);
  const ogTitle =
    input.ogTitle ??
    (input.absoluteTitle ? input.title : `${input.title} · ${SITE_NAME}`);
  const ogDescription = truncateText(input.ogDescription ?? description, 200);
  const canonicalPath = input.canonical ?? input.path;
  const canonicalUrl = absoluteUrl(canonicalPath);
  const pageUrl = absoluteUrl(input.path);

  const imageObj =
    typeof input.ogImage === "string"
      ? {
          url: input.ogImage,
          width: 1200,
          height: 630,
          type: input.ogImage.endsWith(".jpg") || input.ogImage.includes(".jpg?")
            ? "image/jpeg"
            : "image/png",
          alt: ogTitle,
        }
      : input.ogImage
        ? {
            url: input.ogImage.url,
            width: input.ogImage.width ?? 1200,
            height: input.ogImage.height ?? 630,
            ...(input.ogImage.type ? { type: input.ogImage.type } : {}),
            alt: input.ogImage.alt ?? ogTitle,
          }
        : DEFAULT_OG_IMAGE;

  return {
    title: input.absoluteTitle ? { absolute: input.title } : input.title,
    description,
    ...(input.keywords ? { keywords: input.keywords } : {}),
    alternates: {
      canonical: canonicalUrl,
      types: { "application/rss+xml": "/feed.xml" },
    },
    ...(input.robots ? { robots: input.robots } : {}),
    openGraph: {
      type: input.ogType ?? "website",
      locale: "en_US",
      siteName: SITE_NAME,
      url: pageUrl,
      title: ogTitle,
      description: ogDescription,
      images: [imageObj],
    },
    twitter: {
      card: "summary_large_image",
      title: ogTitle,
      description: ogDescription,
      images: [imageObj.url],
    },
  };
}

export type JsonLdNode = Record<string, unknown>;

export function serializeJsonLd(
  data: JsonLdNode | readonly JsonLdNode[],
): string {
  return JSON.stringify(data).replace(/</g, "\\u003c");
}

export function organizationAndWebsiteJsonLd(): JsonLdNode {
  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Organization",
        "@id": `${SITE_URL}/#organization`,
        name: SITE_NAME,
        url: SITE_URL,
        logo: {
          "@type": "ImageObject",
          url: `${SITE_URL}/icon.svg`,
        },
        description:
          "Open-source scientific paper checker and post-publication peer review workbench for reproducible calculations, statistical forensics, and source-data verification.",
        sameAs: [
          "https://github.com/dnncha/pubbug",
          "https://bunsen.science/",
        ],
      },
      {
        "@type": "WebSite",
        "@id": `${SITE_URL}/#website`,
        url: SITE_URL,
        name: SITE_NAME,
        description:
          "Check scientific paper numbers, p-values, GRIM means, and source spreadsheets locally in your browser.",
        publisher: { "@id": `${SITE_URL}/#organization` },
        inLanguage: "en",
        license: "https://opensource.org/licenses/MIT",
        potentialAction: {
          "@type": "SearchAction",
          target: {
            "@type": "EntryPoint",
            urlTemplate: `${SITE_URL}/?q={search_term_string}#findings`,
          },
          "query-input": "required name=search_term_string",
        },
      },
    ],
  };
}

export function breadcrumbJsonLd(
  items: readonly { name: string; path: string }[],
): JsonLdNode {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: items.map((item, idx) => ({
      "@type": "ListItem",
      position: idx + 1,
      name: item.name,
      item: absoluteUrl(item.path),
    })),
  };
}

export function webApplicationJsonLd(input: {
  name: string;
  description: string;
  path: string;
  category?: string | undefined;
  operatingSystem?: string | undefined;
  softwareVersion?: string | undefined;
  downloadUrl?: string | undefined;
  featureList?: readonly string[] | undefined;
}): JsonLdNode {
  return {
    "@context": "https://schema.org",
    "@type": input.downloadUrl ? "SoftwareApplication" : "WebApplication",
    name: input.name,
    description: input.description,
    url: absoluteUrl(input.path),
    applicationCategory: input.category ?? "EducationalApplication",
    operatingSystem: input.operatingSystem ?? "Any (Web Browser)",
    isAccessibleForFree: true,
    ...(input.softwareVersion
      ? { softwareVersion: input.softwareVersion }
      : {}),
    ...(input.downloadUrl ? { downloadUrl: input.downloadUrl } : {}),
    ...(input.featureList && input.featureList.length > 0
      ? { featureList: [...input.featureList] }
      : {}),
    offers: {
      "@type": "Offer",
      price: "0",
      priceCurrency: "USD",
    },
    publisher: { "@id": `${SITE_URL}/#organization` },
  };
}

export function scholarlyPaperJsonLd(input: {
  title: string;
  path: string;
  doi: string;
  journal?: string | undefined;
  year?: number | undefined;
  authors?: readonly string[] | undefined;
  abstract?: string | undefined;
  sourceUrl?: string | undefined;
  pmid?: string | undefined;
  pmcid?: string | undefined;
  comments?: readonly {
    id: number;
    author: string;
    body: string;
    created: number;
  }[] | undefined;
}): JsonLdNode {
  const identifiers: Record<string, string>[] = [
    { "@type": "PropertyValue", propertyID: "DOI", value: input.doi },
  ];
  if (input.pmid) {
    identifiers.push({
      "@type": "PropertyValue",
      propertyID: "PMID",
      value: input.pmid,
    });
  }
  if (input.pmcid) {
    identifiers.push({
      "@type": "PropertyValue",
      propertyID: "PMCID",
      value: input.pmcid,
    });
  }

  return {
    "@context": "https://schema.org",
    "@type": "WebPage",
    name: `${input.title} · Paper Verification`,
    url: absoluteUrl(input.path),
    isPartOf: { "@id": `${SITE_URL}/#website` },
    mainEntity: {
      "@type": "ScholarlyArticle",
      name: input.title,
      headline: input.title,
      identifier: identifiers,
      ...(input.sourceUrl ? { sameAs: input.sourceUrl } : {}),
      ...(input.year ? { datePublished: String(input.year) } : {}),
      ...(input.abstract ? { abstract: truncateText(input.abstract, 600) } : {}),
      ...(input.journal
        ? {
            isPartOf: {
              "@type": "Periodical",
              name: input.journal,
            },
          }
        : {}),
      ...(input.authors && input.authors.length > 0
        ? {
            author: input.authors.slice(0, 12).map((name) => ({
              "@type": "Person",
              name,
            })),
          }
        : {}),
      ...(input.comments && input.comments.length > 0
        ? {
            commentCount: input.comments.length,
            comment: input.comments.slice(0, 20).map((c) => ({
              "@type": "Comment",
              url: `${absoluteUrl(input.path)}#comment-${c.id}`,
              text: truncateText(c.body, 500),
              dateCreated: new Date(c.created).toISOString(),
              author: { "@type": "Person", name: c.author },
            })),
          }
        : {}),
    },
  };
}

export function findingReportJsonLd(input: {
  id: string;
  title: string;
  description: string;
  path: string;
  paperTitle: string;
  doi: string;
  journal: string;
  year: number;
  sourceUrl: string;
  imageUrl: string;
  category: string;
  author?: string | undefined;
}): JsonLdNode {
  return {
    "@context": "https://schema.org",
    "@type": "TechArticle",
    headline: input.title,
    name: input.title,
    description: truncateText(input.description, 260),
    url: absoluteUrl(input.path),
    image: absoluteUrl(input.imageUrl),
    articleSection: input.category,
    inLanguage: "en",
    author: input.author
      ? { "@type": "Person", name: input.author }
      : { "@id": `${SITE_URL}/#organization` },
    publisher: { "@id": `${SITE_URL}/#organization` },
    about: {
      "@type": "ScholarlyArticle",
      name: input.paperTitle,
      identifier: {
        "@type": "PropertyValue",
        propertyID: "DOI",
        value: input.doi,
      },
      sameAs: input.sourceUrl,
      datePublished: String(input.year),
      isPartOf: {
        "@type": "Periodical",
        name: input.journal,
      },
    },
  };
}

export function checkQaJsonLd(input: {
  question: string;
  text: string;
  path: string;
  paperTitle: string;
  doi: string;
  journal: string;
  year: number;
  sourceUrl: string;
  answers?: readonly {
    id: number;
    author: string;
    body: string;
    created: number;
    score?: number | undefined;
  }[] | undefined;
}): JsonLdNode {
  const answers = input.answers ?? [];
  return {
    "@context": "https://schema.org",
    "@type": "QAPage",
    url: absoluteUrl(input.path),
    mainEntity: {
      "@type": "Question",
      name: input.question,
      text: truncateText(input.text, 500),
      answerCount: answers.length,
      about: {
        "@type": "ScholarlyArticle",
        name: input.paperTitle,
        identifier: {
          "@type": "PropertyValue",
          propertyID: "DOI",
          value: input.doi,
        },
        sameAs: input.sourceUrl,
        datePublished: String(input.year),
        isPartOf: {
          "@type": "Periodical",
          name: input.journal,
        },
      },
      ...(answers.length > 0
        ? {
            suggestedAnswer: answers.slice(0, 10).map((a) => ({
              "@type": "Answer",
              url: `${absoluteUrl(input.path)}#comment-${a.id}`,
              text: truncateText(a.body, 600),
              dateCreated: new Date(a.created).toISOString(),
              upvoteCount: a.score ?? 0,
              author: { "@type": "Person", name: a.author },
            })),
          }
        : {}),
    },
  };
}

export function collectionListJsonLd(input: {
  name: string;
  description: string;
  path: string;
  items: readonly { name: string; path: string; description?: string | undefined }[];
}): JsonLdNode {
  return {
    "@context": "https://schema.org",
    "@type": "CollectionPage",
    name: input.name,
    description: input.description,
    url: absoluteUrl(input.path),
    isPartOf: { "@id": `${SITE_URL}/#website` },
    mainEntity: {
      "@type": "ItemList",
      numberOfItems: input.items.length,
      itemListElement: input.items.slice(0, 50).map((item, idx) => {
        const entry: Record<string, unknown> = {
          "@type": "ListItem",
          position: idx + 1,
          name: item.name,
          url: absoluteUrl(item.path),
        };
        if (item.description) {
          entry.description = truncateText(item.description, 160);
        }
        return entry;
      }),
    },
  };
}

export function recordPostingJsonLd(input: {
  number: number;
  headline: string;
  text: string;
  path: string;
  author: string;
  authorHandle?: string | undefined;
  datePublished: string;
  doi: string;
  imageUrl: string;
  score?: number | undefined;
}): JsonLdNode {
  return {
    "@context": "https://schema.org",
    "@type": "DiscussionForumPosting",
    headline: input.headline,
    text: truncateText(input.text, 800),
    url: absoluteUrl(input.path),
    image: absoluteUrl(input.imageUrl),
    datePublished: input.datePublished,
    author: {
      "@type": "Person",
      name: input.author,
      ...(input.authorHandle
        ? { url: absoluteUrl(`/people/${input.authorHandle}`) }
        : {}),
    },
    publisher: { "@id": `${SITE_URL}/#organization` },
    about: {
      "@type": "ScholarlyArticle",
      identifier: {
        "@type": "PropertyValue",
        propertyID: "DOI",
        value: input.doi,
      },
    },
    ...(typeof input.score === "number"
      ? {
          interactionStatistic: {
            "@type": "InteractionCounter",
            interactionType: "https://schema.org/LikeAction",
            userInteractionCount: Math.max(0, input.score),
          },
        }
      : {}),
  };
}

export function profilePageJsonLd(input: {
  handle: string;
  orcid?: string | undefined;
  contributionCount: number;
}): JsonLdNode {
  return {
    "@context": "https://schema.org",
    "@type": "ProfilePage",
    url: absoluteUrl(`/people/${input.handle}`),
    mainEntity: {
      "@type": "Person",
      name: `@${input.handle}`,
      alternateName: input.handle,
      url: absoluteUrl(`/people/${input.handle}`),
      ...(input.orcid ? { sameAs: [`https://orcid.org/${input.orcid}`] } : {}),
      interactionStatistic: {
        "@type": "InteractionCounter",
        interactionType: "https://schema.org/WriteAction",
        userInteractionCount: input.contributionCount,
      },
    },
  };
}

export function checkSeoTitle(c: {
  title: string;
  journal: string;
  year: number;
  location: string;
}): string {
  const shortPaper = truncateText(c.title, 48);
  return `${shortPaper} (${c.journal}, ${c.year}) · ${truncateText(c.location, 28)} check`;
}

export function checkSeoDescription(c: {
  title: string;
  journal: string;
  year: number;
  doi: string;
  question: string;
  response?: string | undefined;
}): string {
  const shortJournal = truncateText(c.journal, 32);
  const citation = `(${shortJournal}, ${c.year}, DOI ${c.doi})`;
  const titleBudget = Math.max(24, Math.min(54, 128 - citation.length));
  const shortPaper = truncateText(c.title, titleBudget);
  const detail = c.response ? `Author response: ${c.response}` : c.question;
  return truncateText(`${shortPaper} ${citation}. ${detail}`, 160);
}

export function caseSeoDescription(c: {
  paperTitle: string;
  journal: string;
  year: number;
  doi: string;
  location: string;
  summary: string;
  question: string;
}): string {
  const shortJournal = truncateText(c.journal, 32);
  const citationParts = [
    shortJournal,
    c.year > 0 ? String(c.year) : "",
    c.doi ? `DOI ${c.doi}` : "",
  ].filter(Boolean);
  const citation = citationParts.length ? `(${citationParts.join(", ")})` : "";
  const titleBudget = Math.max(24, Math.min(52, 128 - citation.length));
  const shortPaper = truncateText(c.paperTitle, titleBudget);
  const detail = c.summary || c.question || c.location;
  return truncateText(
    `${shortPaper}${citation ? " " + citation : ""} — ${detail}`,
    160,
  );
}
