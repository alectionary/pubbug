import { permanentRedirect } from "next/navigation";
import { first } from "@/lib/weekly";

export default function Page() {
  permanentRedirect("/checks/" + first);
}
