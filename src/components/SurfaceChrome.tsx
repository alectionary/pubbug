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
        : meta.tone === "info"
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
      ? "Records up to date"
      : state === "static-ledger"
        ? "Showing saved records. Live reviews are unavailable."
        : "Live updates unavailable");
  return (
    <span className={`sync-pill sync-pill-${state}`} role="status">
      <span className="sync-dot" aria-hidden="true" />
      <span>{text}</span>
    </span>
  );
}
