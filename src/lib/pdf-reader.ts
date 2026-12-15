export async function loadPdfReader(): Promise<typeof import("pdfjs-dist")> {
  const url = "/pdf-reader";
  const pdf = await import(/* webpackIgnore: true */ url);
  pdf.GlobalWorkerOptions.workerSrc = "/pdf-worker";
  return pdf;
}
