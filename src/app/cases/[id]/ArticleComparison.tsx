import { ArrowUpRight, Download } from "lucide-react";
import type { UnifiedCase } from "@/lib/ledger";
import catalog from "../../../../data/article-comparisons.json";
import styles from "./ArticleComparison.module.css";

type Clip = {
  doi: string;
  location: string;
  label: string;
  description: string;
  bytes: number;
  piano?: { title: string; bytes: number; sha256: string };
};

const comparisons: Record<string, Record<string, Clip>> = catalog;

export function comparisonFor(item: UnifiedCase) {
  const { caseId, claimRevisionHash, doi } = item;
  if (item.origin !== "bunsen" || !claimRevisionHash || item.corrected ||
      !["open", "reproduced"].includes(item.status)) return;
  const clip = comparisons[caseId]?.[claimRevisionHash];
  if (!clip || clip.doi !== doi.toLowerCase()) return;
  return { ...clip, path: `/proof/${caseId}/${claimRevisionHash}/comparison`, caseId };
}

export function ArticleComparison({ comparison }: { comparison: Clip & { path: string; caseId: string } }) {
  const { path, caseId, label, description, doi, location, piano } = comparison;
  const movie = path + (piano ? "-piano.mp4" : ".mp4");
  const bytes = piano?.bytes ?? comparison.bytes;
  const size = bytes < 1_000_000 ? Math.ceil(bytes / 1000) + " kB" : (bytes / 1_000_000).toFixed(1) + " MB";
  return (
    <figure id="film" className={styles.comparison}>
      <video
        width={1080}
        height={1350}
        controls
        playsInline
        preload="none"
        poster={path + ".jpg"}
        src={movie}
        aria-labelledby="comparison-label"
        aria-describedby="comparison-description"
      >
        <track kind="captions" src={path + ".vtt"} srcLang="en" label="English" />
      </video>
      <figcaption>
        <span className={styles.duration}>12 seconds · {piano?.title ?? "Silent video"}</span>
        <strong id="comparison-label">{label}</strong>
        <span id="comparison-description">{description}</span>
        <a className={styles.source} href={"https://doi.org/" + doi}>
          <span>{location} <ArrowUpRight size={16} aria-hidden="true" /></span>
          <span>DOI {doi}</span>
        </a>
        <a className={styles.download} href={movie} download={caseId + "-comparison.mp4"}>
          <Download size={17} aria-hidden="true" />
          <span>Download MP4</span>
          <span>{size}</span>
        </a>
        {piano && (
          <a className={styles.source} href={path + ".mp4"} download={caseId + "-silent.mp4"}>
            <span>Download silent original</span>
          </a>
        )}
      </figcaption>
    </figure>
  );
}
