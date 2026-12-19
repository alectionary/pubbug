import { z } from "zod";
import assessments from "../../../data/specialist-reviews.json";
const detail = z.string().trim().min(1);
export const specialistSchema = z
  .object({
    caseId: detail,
    revision: detail,
    reviewer: detail,
    investigator: detail,
    affiliation: detail,
    expertise: detail,
    disclosure: detail,
    conflictFree: z.literal(true),
    statement: z.string().url().startsWith("https://"),
    comparator: detail,
    endpoints: detail,
    statistics: detail,
    corrections: detail,
    widerEvidence: detail,
    interpretation: detail,
    date: z.string().date(),
  })
  .refine(
    (r) =>
      r.reviewer.toLowerCase() !== r.investigator.toLowerCase() &&
      !/^(?:@?dnncha|bunsen|donncha o['’]toole)$/i.test(r.reviewer),
  );
export const specialists = z.array(specialistSchema).parse(assessments);
