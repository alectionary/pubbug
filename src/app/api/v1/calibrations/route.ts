import { DETECTOR_CALIBRATIONS } from "@/lib/ledger";

export const dynamic = "force-static";

export function GET() {
  return Response.json(
    {
      schema: "bunsen.calibrations.v1",
      count: DETECTOR_CALIBRATIONS.length,
      detectors: DETECTOR_CALIBRATIONS,
    },
    {
      headers: {
        "Access-Control-Allow-Origin": "*",
        "Cache-Control": "public, max-age=300",
      },
    },
  );
}
