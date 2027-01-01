import { manyCopiesSearchUrl } from "@/lib/mirror";
import "../library.css";

export default function LibraryNotFound() {
  return (
    <article className="pb-library">
      <nav className="pb-library-crumb" aria-label="Breadcrumb">
        <a href="/library">← Open paper library</a>
      </nav>
      <h1>Paper not in PubBug’s mirror</h1>
      <p>
        PubBug only mirrors openly licensed papers whose reuse rights we can verify. We don’t have a copy of this
        version ourselves.
      </p>
      <p>
        You might find it on{" "}
        <a href={manyCopiesSearchUrl()} target="_blank" rel="nofollow noopener noreferrer">
          Many Copies ↗
        </a>
        , or <a href="/library">search PubBug’s open paper library</a>.
      </p>
    </article>
  );
}
