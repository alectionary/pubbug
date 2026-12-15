export type Assignment = {
  key: string;
  doi: string;
  question: string;
  location: string;
  kind: "checks" | "pcve";
  workbook?: string;
};

export function studioLink(key: string) {
  return "/studio?check=" + encodeURIComponent(key);
}

export function assignmentPrompt(task: Assignment) {
  return [
    "Focus on " + task.location + ".",
    task.question,
    "Treat the question as an unverified claim. Show the source values, calculation and strongest alternative explanation. If the necessary table, correction or supplement is missing, say exactly what you still need. Do not infer a verdict from missing evidence.",
  ].join(" ");
}
