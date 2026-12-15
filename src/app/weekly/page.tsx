import { redirect } from "next/navigation";
import { scheduled, currentWeek } from "@/lib/weekly";
import { channels } from "@/lib/participation";
export const dynamic = "force-dynamic";
export default async function Page({searchParams}: {searchParams: Promise<{via?:string}>}) {
  const {via} = await searchParams;
  redirect("/weekly/" + scheduled(currentWeek()) + (channels.some(c => c === via) ? "?via=" + via : ""));
}
