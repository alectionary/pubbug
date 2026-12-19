export function matchesAuthor(
  id: string,
  number: number,
  authors: { ORCID?: string }[],
  links: { url?: { value?: string } }[],
) {
  return (
    authors.some((a) => a.ORCID?.replace(/^http:/, "https:") === "https://orcid.org/" + id) &&
    links.some((l) => l.url?.value === "https://pubbug.org/records/" + number)
  );
}
