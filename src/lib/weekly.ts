import { leads } from "./checks";
import { records } from "./challenge";
import type { community } from "./store";

export const first = "williams-2019-cephalopod-pigment-ph-duplication";
export const workbook7 = "https://pmc-oa-opendata.s3.amazonaws.com/PMC6397165.1/41467_2019_8891_MOESM9_ESM.xlsx";
const initial = [first, "jolley-2014-vaccine-conspiracy-mediation", "yu-2022-lithium-pouch-cell-replicate-duplication", "mo-2025-piezo1-image-duplication", "gold-2024-smartdelay", "zhang-2023-catalyst-curves"];
const order = [...new Set([...initial, ...leads.map(c => c.slug)])];
export const currentWeek = () => Math.max(0, Math.floor((Date.now() - Date.UTC(2026,11,14)) / 604800000));
export const scheduled = (i: number) => order[i % order.length];
export function founders(data: Awaited<ReturnType<typeof community>>) {
  return [...new Set(records(data).filter(r=>r.entry.reviewLabel!=="AI reviewed").reverse().map(r => r.entry.handle))].slice(0,25);
}
