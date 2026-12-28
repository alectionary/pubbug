import { paperLink } from "@/lib/community-meta";
import { paperIdentifier } from "@/lib/domain/paper-directory";

export function PaperContext({ query, task }: { query: unknown; task: string }) {
  const id = typeof query === "string" && paperIdentifier(query);
  if (!id) return null;
  return (
    <nav aria-label="Breadcrumb" className="breadcrumb-bar">
      <a href={paperLink(id)}>Paper record</a>
      <span aria-hidden="true">/</span>
      <span>{task}</span>
    </nav>
  );
}
