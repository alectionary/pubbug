import type { Metadata } from "next";
import { truncateText } from "./text";

export { truncateText };

export const SITE_URL = "https://pubbug.org";
export const SITE_NAME = "PubBug";

export const DEFAULT_OG_IMAGE = {
  url: "/og.jpg?v=6afe6ab9",
  width: 1200,
  height: 630,
  type: "image/jpeg",
  alt: "PubBug: audit published calculations and share reproducible scientific evidence.",
} as const;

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
      url: canonicalUrl,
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
          url: `${SITE_URL}/icon-512.png`,
          width: 512,
          height: 512,
        },
        description:
          "Open-source paper verification platform combining a replayable, cross-auditor DOI ledger with private browser-local manuscript checks.",
        knowsAbout: [
          "Post-publication peer review",
          "Scientific reproducibility",
          "Statistical consistency checks",
          "Source data forensics",
          "Pre-submission manuscript checks",
        ],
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
          "Verify published math across replayable proofs, 11 external AI audits, and passed scans, or check your own draft privately in this browser.",
        publisher: { "@id": `${SITE_URL}/#organization` },
        inLanguage: "en",
        license: "https://opensource.org/licenses/MIT",
        potentialAction: {
          "@type": "SearchAction",
          target: {
            "@type": "EntryPoint",
            urlTemplate: `${SITE_URL}/cases?q={search_term_string}`,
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
  description?: string | undefined;
  imageUrl?: string | undefined;
  dateModified?: string | undefined;
  findings?: readonly {
    name: string;
    description?: string | undefined;
    path: string;
    datePublished?: string | undefined;
  }[] | undefined;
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

  const doiSameAs = /^10\.\d{4,9}\//i.test(input.doi)
    ? `https://doi.org/${input.doi}`
    : undefined;
  const sameAsList = [doiSameAs, input.sourceUrl].filter(
    (v, i, arr): v is string => Boolean(v) && arr.indexOf(v) === i,
  );

  const scholarlyArticle: JsonLdNode = {
    "@type": "ScholarlyArticle",
    name: input.title,
    headline: input.title,
    identifier: identifiers,
    ...(sameAsList.length === 1
      ? { sameAs: sameAsList[0] }
      : sameAsList.length > 1
        ? { sameAs: sameAsList }
        : {}),
    ...(input.year && input.year > 0 ? { datePublished: String(input.year) } : {}),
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
  };

  const findings = input.findings ?? [];
  const hasFindings = findings.length > 0;

  return {
    "@context": "https://schema.org",
    "@type": "WebPage",
    name: `${input.title} · Post-publication review`,
    ...(input.description ? { description: truncateText(input.description, 260) } : {}),
    url: absoluteUrl(input.path),
    ...(input.imageUrl ? { image: absoluteUrl(input.imageUrl) } : {}),
    ...(input.dateModified ? { dateModified: input.dateModified } : {}),
    inLanguage: "en",
    isPartOf: { "@id": `${SITE_URL}/#website` },
    publisher: { "@id": `${SITE_URL}/#organization` },
    about: scholarlyArticle,
    mainEntity: hasFindings
      ? {
          "@type": "ItemList",
          name: `Findings and statistical checks for ${truncateText(input.title, 80)}`,
          numberOfItems: findings.length,
          itemListElement: findings.slice(0, 25).map((finding, idx) => ({
            "@type": "ListItem",
            position: idx + 1,
            item: {
              "@type": "TechArticle",
              name: finding.name,
              headline: finding.name,
              url: absoluteUrl(finding.path),
              ...(finding.description
                ? { description: truncateText(finding.description, 220) }
                : {}),
              ...(finding.datePublished ? { datePublished: finding.datePublished } : {}),
              publisher: { "@id": `${SITE_URL}/#organization` },
            },
          })),
        }
      : scholarlyArticle,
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
  datePublished?: string | undefined;
  dateModified?: string | undefined;
  pmid?: string | undefined;
  pmcid?: string | undefined;
  paperAuthors?: readonly string[] | undefined;
  keywords?: readonly string[] | undefined;
}): JsonLdNode {
  const identifiers: Record<string, string>[] = [
    { "@type": "PropertyValue", propertyID: "DOI", value: input.doi },
  ];
  if (input.pmid) {
    identifiers.push({ "@type": "PropertyValue", propertyID: "PMID", value: input.pmid });
  }
  if (input.pmcid) {
    identifiers.push({ "@type": "PropertyValue", propertyID: "PMCID", value: input.pmcid });
  }
  const doiSameAs = /^10\.\d{4,9}\//i.test(input.doi)
    ? `https://doi.org/${input.doi}`
    : input.sourceUrl;
  const url = absoluteUrl(input.path);

  return {
    "@context": "https://schema.org",
    "@type": "TechArticle",
    headline: truncateText(input.title, 110),
    name: input.title,
    description: truncateText(input.description, 260),
    url,
    mainEntityOfPage: { "@type": "WebPage", "@id": url },
    image: absoluteUrl(input.imageUrl),
    articleSection: input.category,
    inLanguage: "en",
    ...(input.datePublished ? { datePublished: input.datePublished } : {}),
    ...(input.dateModified
      ? { dateModified: input.dateModified }
      : input.datePublished
        ? { dateModified: input.datePublished }
        : {}),
    ...(input.keywords && input.keywords.length > 0
      ? { keywords: input.keywords.join(", ") }
      : {}),
    author: input.author
      ? { "@type": "Person", name: input.author }
      : { "@id": `${SITE_URL}/#organization` },
    publisher: { "@id": `${SITE_URL}/#organization` },
    about: {
      "@type": "ScholarlyArticle",
      name: input.paperTitle,
      headline: input.paperTitle,
      identifier: identifiers.length === 1 ? identifiers[0] : identifiers,
      sameAs: doiSameAs,
      ...(input.year > 0 ? { datePublished: String(input.year) } : {}),
      ...(input.journal
        ? {
            isPartOf: {
              "@type": "Periodical",
              name: input.journal,
            },
          }
        : {}),
      ...(input.paperAuthors && input.paperAuthors.length > 0
        ? {
            author: input.paperAuthors.slice(0, 10).map((name) => ({
              "@type": "Person",
              name,
            })),
          }
        : {}),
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
  dateCreated?: string | undefined;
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
      ...(input.dateCreated ? { dateCreated: input.dateCreated } : {}),
      author: { "@id": `${SITE_URL}/#organization` },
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
        ...(input.year > 0 ? { datePublished: String(input.year) } : {}),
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
  totalItems?: number | undefined;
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
      numberOfItems: input.totalItems ?? input.items.length,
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

export function faqPageJsonLd(input: {
  path: string;
  items: readonly { question: string; answer: string }[];
}): JsonLdNode {
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    url: absoluteUrl(input.path),
    mainEntity: input.items.map((item) => ({
      "@type": "Question",
      name: item.question,
      acceptedAnswer: {
        "@type": "Answer",
        text: item.answer,
      },
    })),
  };
}

export function articleJsonLd(input: {
  headline: string;
  description: string;
  path: string;
  imageUrl?: string | undefined;
  datePublished?: string | undefined;
  dateModified?: string | undefined;
  section?: string | undefined;
  type?: "TechArticle" | "Article" | "Report" | undefined;
}): JsonLdNode {
  const url = absoluteUrl(input.path);
  return {
    "@context": "https://schema.org",
    "@type": input.type ?? "TechArticle",
    headline: truncateText(input.headline, 110),
    name: input.headline,
    description: truncateText(input.description, 260),
    url,
    mainEntityOfPage: { "@type": "WebPage", "@id": url },
    image: absoluteUrl(input.imageUrl ?? DEFAULT_OG_IMAGE.url),
    inLanguage: "en",
    ...(input.section ? { articleSection: input.section } : {}),
    ...(input.datePublished ? { datePublished: input.datePublished } : {}),
    ...(input.dateModified
      ? { dateModified: input.dateModified }
      : input.datePublished
        ? { dateModified: input.datePublished }
        : {}),
    author: { "@id": `${SITE_URL}/#organization` },
    publisher: { "@id": `${SITE_URL}/#organization` },
    isPartOf: { "@id": `${SITE_URL}/#website` },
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
  paperTitle?: string | undefined;
  journal?: string | undefined;
  year?: number | undefined;
  comments?: readonly {
    id: number;
    author: string;
    body: string;
    created: number;
  }[] | undefined;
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
      ...(input.paperTitle ? { name: input.paperTitle } : {}),
      identifier: {
        "@type": "PropertyValue",
        propertyID: "DOI",
        value: input.doi,
      },
      ...(/^10\.\d{4,9}\//i.test(input.doi)
        ? { sameAs: `https://doi.org/${input.doi}` }
        : {}),
      ...(input.year && input.year > 0 ? { datePublished: String(input.year) } : {}),
      ...(input.journal
        ? { isPartOf: { "@type": "Periodical", name: input.journal } }
        : {}),
    },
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

function compactShortCitation(shortCitation?: string | null): string {
  if (!shortCitation) return "";
  return shortCitation
    .replace(/\s+et\s+al\.?/i, "")
    .replace(/[()]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function leadingPaperTag(paperTitle: string): string {
  const clean = paperTitle
    .replace(/^(?:RETRACTED|CORRIGENDUM|ERRATUM|WITHDRAWN):\s*/i, "")
    .replace(/\s+/g, " ")
    .trim();
  const colonIdx = clean.indexOf(":");
  if (colonIdx >= 4 && colonIdx <= 26) {
    return clean.slice(0, colonIdx).trim();
  }
  return truncateText(clean, 28);
}

function compactCitation(
  journal?: string,
  year?: number,
  doi?: string,
): string {
  const cleanJournal = journal ? journal.replace(/\s+/g, " ").trim() : "";
  const yearPart = year && year > 0 ? String(year) : "";
  const doiPart = doi ? `DOI ${doi}` : "";
  if (cleanJournal && cleanJournal.length <= 26) {
    const withJournal = `(${[cleanJournal, yearPart, doiPart].filter(Boolean).join(", ")})`;
    if (withJournal.length <= 64) return withJournal;
  }
  const withoutJournal = [yearPart, doiPart].filter(Boolean);
  if (withoutJournal.length > 0) {
    const compact = `(${withoutJournal.join(", ")})`;
    if (compact.length <= 68 || !doiPart) return compact;
  }
  return doiPart ? `(${doiPart})` : "";
}

function appendCitationWithinLimit(
  lead: string,
  journal?: string,
  year?: number,
  doi?: string,
): string {
  const fullCitation = compactCitation(journal, year, doi);
  if (!fullCitation) return truncateText(lead, 160);
  const doiOnly = doi ? `(DOI ${doi})` : "";
  const citation =
    lead.length + fullCitation.length + 2 <= 160 || !doiOnly
      ? fullCitation
      : doiOnly;
  const leadBudget = 160 - citation.length - 1;
  if (leadBudget < 20) return truncateText(`${lead} ${citation}`, 160);
  const trimmedLead = truncateText(lead, leadBudget);
  const sep = /[.!?…]$/.test(trimmedLead) ? " " : ". ";
  if (trimmedLead.length + sep.length + citation.length <= 160) {
    return `${trimmedLead}${sep}${citation}`;
  }
  return `${truncateText(lead, Math.max(16, 160 - citation.length - 2))} ${citation}`;
}

export function datasetJsonLd(input: {
  name: string;
  alternateName?: readonly string[] | undefined;
  description: string;
  path: string;
  dateModified?: string | undefined;
  distributions: readonly {
    contentUrl: string;
    encodingFormat: string;
  }[];
}): JsonLdNode {
  return {
    "@context": "https://schema.org",
    "@type": "Dataset",
    name: input.name,
    ...(input.alternateName && input.alternateName.length > 0
      ? { alternateName: [...input.alternateName] }
      : {}),
    description: input.description,
    url: absoluteUrl(input.path),
    isAccessibleForFree: true,
    license: "https://opensource.org/licenses/MIT",
    creator: { "@id": `${SITE_URL}/#organization` },
    ...(input.dateModified ? { dateModified: input.dateModified } : {}),
    distribution: input.distributions.map((dist) => ({
      "@type": "DataDownload",
      contentUrl: absoluteUrl(dist.contentUrl),
      encodingFormat: dist.encodingFormat,
    })),
  };
}

export function paperSeoTitle(input: {
  rechecked?: boolean;
  paperTitle: string;
  shortCitation?: string | null | undefined;
  journal?: string | undefined;
  year?: number | undefined;
  caseCount?: number | undefined;
  observationCount?: number | undefined;
  imageAudit?: boolean | undefined;
  passedCount?: number | undefined;
  retracted?: boolean | undefined;
  corrected?: boolean | undefined;
  findingHeadline?: string | undefined;
}): string {
  const cleanTitle = input.paperTitle
    .replace(/^(?:RETRACTED|WITHDRAWN):\s*/i, "")
    .replace(/\s+/g, " ")
    .trim();
  const caseCount = input.caseCount ?? 0;
  const obsCount = input.observationCount ?? 0;
  const passedCount = input.passedCount ?? 0;

  let suffix = "Paper record";
  if (input.retracted) {
    suffix = caseCount > 0 ? "Retracted · Evidence" : "Retracted paper";
  } else if (input.corrected) {
    suffix = caseCount > 0 ? "Corrected · Check" : "Correction recorded";
  } else if (caseCount > 1) {
    suffix = `${caseCount} findings`;
  } else if (caseCount === 1) {
    const cleanHook = input.findingHeadline
      ? input.findingHeadline.replace(/\s+/g, " ").trim()
      : "";
    suffix =
      cleanHook.length > 0 && cleanHook.length <= 24 ? cleanHook : "Audit";
  } else if (input.imageAudit) {
    suffix = "Image audit";
  } else if (obsCount > 0) {
    suffix =
      obsCount === 1
        ? "Statistical observation"
        : `${obsCount} statistical observations`;
  } else if (input.rechecked) {
    suffix = "Audit recheck";
  } else if (passedCount > 0) {
    suffix = `${passedCount} ${passedCount === 1 ? "check" : "checks"} passed`;
  }

  const maxTitleLen = Math.max(24, 62 - suffix.length - 3);
  const shortPaper = truncateText(cleanTitle, maxTitleLen);
  return `${shortPaper} · ${suffix}`;
}

export function paperSeoDescription(input: {
  paperTitle: string;
  doi: string;
  journal?: string | undefined;
  year?: number | undefined;
  shortCitation?: string | null | undefined;
  retracted?: boolean | undefined;
  corrected?: boolean | undefined;
  caseCount?: number | undefined;
  findingHeadline?: string | undefined;
  findingSummary?: string | undefined;
  observationLocation?: string | undefined;
  observationText?: string | undefined;
  observationCount?: number | undefined;
  passedCount?: number | undefined;
}): string {
  let lead = "";
  const statusTag = input.retracted
    ? "Retracted: "
    : input.corrected
      ? "Corrected: "
      : "";

  if (input.observationText) {
    const countPrefix =
      input.observationCount && input.observationCount > 1
        ? `${input.observationCount} checks. `
        : "";
    const loc = input.observationLocation
      ? input.observationLocation.split(" · ")[0] + ": "
      : "";
    lead = `${countPrefix}${loc}${input.observationText}`;
  } else if (input.findingSummary || input.findingHeadline) {
    const countPrefix =
      input.caseCount && input.caseCount > 1
        ? `${input.caseCount} findings: `
        : "";
    const cleanHeadline = input.findingHeadline?.replace(/\s+/g, " ").trim() ?? "";
    const cleanSummary = input.findingSummary?.replace(/\s+/g, " ").trim() ?? "";
    const summaryHasHeadline =
      cleanHeadline.length > 0 &&
      cleanSummary.toLowerCase().startsWith(cleanHeadline.toLowerCase());
    const body =
      cleanHeadline && cleanSummary && !summaryHasHeadline && cleanHeadline.length <= 75
        ? `${cleanHeadline}${/[.!?]$/.test(cleanHeadline) ? "" : "."} ${cleanSummary}`
        : cleanSummary || cleanHeadline;
    lead = `${statusTag}${countPrefix}${body}`;
  } else if (input.passedCount && input.passedCount > 0) {
    lead = `${input.passedCount} compatibility ${input.passedCount === 1 ? "check" : "checks"} passed in this paper with no discrepancies flagged.`;
  } else {
    lead = `${statusTag}Post-publication check and evidence record for ${truncateText(input.paperTitle, 64)}.`;
  }

  return appendCitationWithinLimit(lead, input.journal, input.year, input.doi);
}

export function caseSeoTitle(input: {
  headline: string;
  paperTitle: string;
  shortCitation?: string | null | undefined;
  journal?: string | undefined;
  year?: number | undefined;
  statusTag?: string | undefined;
}): string {
  const cleanHeadline = input.headline.replace(/\s+/g, " ").trim();
  const compactAuthor = compactShortCitation(input.shortCitation);
  const paperPrefix = leadingPaperTag(input.paperTitle);
  const cleanJournal = input.journal
    ? input.journal.replace(/\s+/g, " ").trim()
    : "";

  const headlineLower = cleanHeadline.toLowerCase();
  const prefixAlreadyInHeadline =
    paperPrefix.length > 0 &&
    !paperPrefix.endsWith("…") &&
    headlineLower.includes(paperPrefix.toLowerCase());
  const authorAlreadyInHeadline =
    compactAuthor.length > 0 &&
    headlineLower.includes(compactAuthor.split(" ")[0]?.toLowerCase() ?? "");

  let paperRef = "";
  if (compactAuthor && !authorAlreadyInHeadline && compactAuthor.length <= 22) {
    paperRef = compactAuthor;
  } else if (
    !prefixAlreadyInHeadline &&
    paperPrefix.length > 0 &&
    !paperPrefix.endsWith("…") &&
    paperPrefix.length <= 16
  ) {
    const withYear =
      input.year && input.year > 0
        ? `${paperPrefix} (${input.year})`
        : paperPrefix;
    paperRef = withYear.length <= 22 ? withYear : paperPrefix;
  } else if (cleanJournal && cleanJournal.length <= 16) {
    const withYear =
      input.year && input.year > 0
        ? `${cleanJournal}, ${input.year}`
        : cleanJournal;
    paperRef = withYear.length <= 22 ? withYear : cleanJournal;
  }

  const prefix = input.statusTag ? `${input.statusTag}: ` : "";
  const maxLen = 58;
  if (!paperRef) {
    return truncateText(`${prefix}${cleanHeadline}`, maxLen);
  }
  const suffix = ` · ${paperRef}`;
  const headlineBudget = maxLen - suffix.length - prefix.length;
  if (headlineBudget < 26) {
    return truncateText(`${prefix}${cleanHeadline}`, maxLen);
  }
  return `${prefix}${truncateText(cleanHeadline, headlineBudget)}${suffix}`;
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
  lead?: string | undefined;
}): string {
  const detail = (c.lead || c.summary || c.question || c.location || c.paperTitle)
    .replace(/\s+/g, " ")
    .trim();
  return appendCitationWithinLimit(detail, c.journal, c.year, c.doi);
}
