import { ManuscriptChecker } from "@/components/ManuscriptChecker";
import { getManagedAiCapabilities } from "@/lib/managed-ai";

export const dynamic = "force-dynamic";

export default function Page() {
  const capabilities = getManagedAiCapabilities();
  return <ManuscriptChecker initialCapabilities={capabilities} />;
}
