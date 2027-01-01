import { z } from "zod";
import { PreflightSchema } from "./forensics/preflight-schema";

export const MissionReadingSchema = PreflightSchema.pick({
  proof: true,
  secondDiffR: true,
  controlSecondDiffR: true,
  relResidual: true,
  controlRelResidual: true,
  pixelChallenge: true,
  spreadsheetEvidence: true,
  sourceSha256: true,
}).extend({
  mission_id: z.string().trim().min(1),
  lease_id: z.string().trim().min(3).max(80),
  lease_token: z.string().trim().min(10).max(160).optional(),
  idempotency_key: z.string().trim().min(4).max(120).optional(),
  revise_to_clean: z.boolean().optional(),
  benign_note: z.string().max(1500).optional(),
  lens: PreflightSchema.shape.lens.optional(),
  summary: z.string().max(2000).optional(),
  competing_explanations_tested: z.array(z.string().max(400)).max(12).optional(),
  draft: z.unknown().optional(),
});

export type MissionReading = z.infer<typeof MissionReadingSchema>;
