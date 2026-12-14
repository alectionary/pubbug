import { dataset } from "@/lib/dataset";
import { items } from "@/lib/registry";

export function GET() {
  return Response.json(dataset(items), {
    headers: {
      "Content-Disposition": 'attachment; filename="pubbug.json"',
      "Access-Control-Allow-Origin": "*",
    },
  });
}
