import { permanentRedirect } from "next/navigation";
import { channels } from "@/lib/participation";

export default async function Page({searchParams}:{searchParams:Promise<{via?:string}>}) {
  const {via}=await searchParams;
  permanentRedirect("/start"+(channels.some(c=>c===via)?"?via="+via:""));
}
