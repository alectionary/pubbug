import { Lock, ShieldCheck, Globe, Server } from "lucide-react";
import {
  PRIVACY_BOUNDARIES,
  type LiveSyncState,
  type PrivacyBoundary,
} from "@/lib/domain/surface-architecture";

export function PrivacyBadge({
  boundary,
  compact = false,
}: {
  boundary: PrivacyBoundary;
  compact?: boolean;
}) {
  const meta = PRIVACY_BOUNDARIES[boundary];
  const Icon =
    boundary === "local-browser"
      ? Lock
      : boundary === "isolated-preflight" || boundary === "private-manuscript"
        ? ShieldCheck
        : boundary === "identifier-lookup"
          ? Globe
          : Server;
  return (
    <span
      className={`privacy-badge privacy-badge-${meta.tone}`}
      title={meta.detail}
    >
      <Icon size={12} aria-hidden="true" />
      <span>{compact ? meta.shortLabel : meta.label}</span>
    </span>
  );
}

export function SyncStatus({
  state,
  label,
}: {
  state: LiveSyncState;
  label?: string;
}) {
  const text =
    label ||
    (state === "live"
      ? "Live ledger synced"
      : state === "static-ledger"
        ? "Synced ledger · live community counts offline"
        : "Live store offline");
  return (
    <span className={`sync-pill sync-pill-${state}`} role="status">
      <span className="sync-dot" aria-hidden="true" />
      <span>{text}</span>
    </span>
  );
}
