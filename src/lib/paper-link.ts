export function paperLink(doi: string) {
  return "/paper/" + encodeURIComponent(doi);
}
