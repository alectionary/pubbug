import type { UnifiedCase } from "../ledger";

export function currentDurability(c: UnifiedCase) {
  return (
    c.origin === "bunsen" &&
    c.caseId === "BSN-P-B4A510EA" &&
    c.doi === "10.1038/s44160-023-00444-x" &&
    c.claimRevisionHash === "a0afcabed8a6cd77ec6ad7a3720a304c8f07d14e9de80f9e2851de5abe73080f" &&
    !c.impactWithdrawn &&
    !c.corrected &&
    ["open", "reproduced", "disputed"].includes(c.baseStatus) &&
    c.sourceStatus !== "retracted" &&
    c.investigationPacket.sourceArtifacts.some(
      (file) => file.sha256 === "620756addd763dcbfd959247dd7dd6cc95c582c0cc111c66280c1c02fab4a517",
    )
  );
}
