import { isReplyCheckUrl } from "./reply-inputs";

export type QuestionNote = {
  body: string;
  doi: string;
  location: string;
  excerpt: string;
  evidenceUrl?: string | undefined;
  replyTo?: number | undefined;
};

export function invitationText(note: QuestionNote, path: string, published?: number) {
  const target = published ?? note.replyTo;
  const page = target ? "/records/" + target :
    /^\/cases\/[a-z0-9._-]+$/i.test(path) ? path : "/paper/" + encodeURIComponent(note.doi);
  const url = "https://pubbug.org" + page + "?via=invite" + (target ? "" : "#discussion");
  const source = note.evidenceUrl && (isReplyCheckUrl(note.evidenceUrl) ||
    /^https:\/\/pubbug\.org\/library\/[a-z0-9._-]+#[a-z0-9-]+$/i.test(note.evidenceUrl))
    ? note.evidenceUrl : "";
  return [
    note.location !== "Paper" ? note.location : "",
    published ? "" : note.excerpt && "“" + note.excerpt + "”",
    note.body.trim(),
    source,
    url
  ].filter(Boolean).join("\n\n");
}

export const passageKey = "pubbug:library-passage";

export function readPassage(raw: string | null, doi: string, now: number) {
  if (!raw) return;
  try {
    const value = JSON.parse(raw);
    if (typeof value?.doi !== "string" || value.doi.toLowerCase() !== doi.toLowerCase()
      || !Number.isSafeInteger(value.created) || value.created > now || now - value.created > 300000
      || typeof value.source !== "string" || value.source.length > 300
      || !/^https:\/\/pubbug\.org\/library\/[a-z0-9._-]+#[a-z0-9-]+$/i.test(value.source)
      || typeof value.excerpt !== "string" || value.excerpt.length > 500) return;
    return { body: "", source: value.source as string, excerpt: value.excerpt as string };
  } catch {
    return;
  }
}
