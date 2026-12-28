import { resultTrace } from "@/lib/domain/result-trace";

export function GET(){
  return Response.json(resultTrace);
}
