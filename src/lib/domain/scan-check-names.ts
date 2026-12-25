import type { ScanSuiteId } from "@/lib/domain/scan-registry";

export const checkNames: Record<ScanSuiteId, string> = {
  prng: "Random number patterns",
  "image-forensics": "Images",
  "stat-consistency": "Statistics",
  "source-data": "Spreadsheets",
  "pdf-forensics": "PDF figures",
  "abstract-math": "Abstract arithmetic",
};
