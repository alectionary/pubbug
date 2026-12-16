import type * as PdfJsDist from "pdfjs-dist";

export async function loadPdfReader(): Promise<typeof PdfJsDist> {
  const url = "/pdf-reader";
  const pdf: typeof PdfJsDist = await import(/* webpackIgnore: true */ url);
  pdf.GlobalWorkerOptions.workerSrc = "/pdf-worker";
  return pdf;
}
