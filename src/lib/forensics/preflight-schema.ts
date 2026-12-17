import { z } from "zod";
import { PROOF_CLAIM } from "./anti-fp";
import { ProofMethodSchema, ProofOperatorSchema } from "../proof";

export const PreflightSchema = z.object({
  doi: z.string().max(200).optional(),
  lens: z.enum([
    "Image / Blot",
    "Spectra / Vector",
    "Spreadsheet / Source Data",
    "Math / Tables",
    "ML Code",
  ]),
  location: z.string().max(200),
  summary: z.string().min(5).max(4000),
  excerpt: z.string().max(4000).optional(),
  paperText: z.string().max(60000).optional(),
  competingExplanationsTested: z.array(z.string().max(300)).max(12).optional(),
  secondDiffR: z.number().min(-1).max(1).optional(),
  controlSecondDiffR: z.number().min(-1).max(1).optional(),
  relResidual: z.number().min(0).optional(),
  controlRelResidual: z.number().min(0).optional(),
  pixelChallenge: z
    .object({
      centerR: z.number().min(-1).max(1),
      maxControlR: z.number().min(-1).max(1),
      quadrantMinR: z.number().min(-1).max(1).optional(),
      overlapping: z.boolean().optional(),
    })
    .optional(),
  spreadsheetEvidence: z
    .object({
      hasFormulaCells: z.boolean().optional(),
      possibleAxis: z.boolean().optional(),
      beforeDisagrees: z.boolean().optional(),
      afterDisagrees: z.boolean().optional(),
      literalCellCount: z.number().int().min(1).optional(),
      matchesPublishedPlot: z.boolean().optional(),
      rebuiltFromSiblingSheet: z.boolean().optional(),
      siblingSheetName: z.string().max(120).optional(),
      captionUnitVerified: z.boolean().optional(),
      rowUnit: z.string().max(160).optional(),
    })
    .optional(),
  sourceSha256: z.string().max(128).optional(),
  sourceFormat: z
    .enum(["pdf", "xml_html_only", "xlsx_csv", "image", "code"])
    .optional(),
  uninspectedSupplements: z.array(z.string().max(160)).max(20).optional(),
  proof: z
    .object({
      method: ProofMethodSchema,
      inputs: z.array(z.number().finite()).min(1).max(6),
      reported: z.string(),
      operator: ProofOperatorSchema,
      claim: z.literal(PROOF_CLAIM, {
        message:
          'proof is only for arithmetic-mismatch claims; set proof.claim to "arithmetic_mismatch", or omit proof and use secondDiffR / the lens evidence for duplication findings.',
      }),
    })
    .optional(),
});
