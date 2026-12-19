"use client";

import { useEffect, useRef, useState } from "react";
import type { CreditPackId, UnifiedCreditWallet } from "@/lib/domain/credits";

export function useCreditCheckout(returnPath: "/notebook" | "/validate", refresh: () => Promise<void>) {
  const [checkoutBusy, setBusy] = useState<CreditPackId | null>(null);
  const [checkoutNotice, setNotice] = useState("");
  const [session, setSession] = useState("");
  const refreshWallet = useRef(refresh);
  useEffect(() => {
    refreshWallet.current = refresh;
  }, [refresh]);

  useEffect(() => {
    if (!session) return;
    let active = true;
    let checking = false;
    const check = async () => {
      if (checking || document.hidden) return;
      checking = true;
      try {
        const res = await fetch("/api/credits", { cache: "no-store" });
        if (!res.ok) return;
        const wallet: UnifiedCreditWallet = await res.json();
        if (!active || !wallet.transactions.some(t => t.kind === "stripe" && t.ref === session)) return;
        setSession("");
        setNotice("Payment confirmed. Your credits are ready.");
        await refreshWallet.current();
      } catch {
        if (active) setNotice("Waiting for confirmation. You can refresh your balance here.");
      } finally {
        checking = false;
      }
    };
    const interval = window.setInterval(check, 4000);
    const timeout = window.setTimeout(() => {
      setSession("");
      setNotice("If you paid, refresh your balance before buying again.");
    }, 300000);
    window.addEventListener("focus", check);
    document.addEventListener("visibilitychange", check);
    return () => {
      active = false;
      window.clearTimeout(timeout);
      window.clearInterval(interval);
      window.removeEventListener("focus", check);
      document.removeEventListener("visibilitychange", check);
    };
  }, [session]);

  async function startCheckout(packId: CreditPackId) {
    const tab = window.open("about:blank", "_blank");
    if (!tab) {
      setNotice("Allow a new tab for Stripe checkout and try again. Your work is still here.");
      return;
    }
    tab.opener = null;
    tab.document.title = "Opening Stripe Checkout";
    tab.document.body.textContent = "Opening Stripe Checkout… Your review stays in the original tab.";
    setBusy(packId);
    setNotice("");
    try {
      const res = await fetch("/api/credits/checkout", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ packId, returnPath }),
      });
      const data = (await res.json()) as { checkoutUrl?: string; sessionId?: string; error?: string };
      if (!res.ok || !data.checkoutUrl || !data.sessionId || new URL(data.checkoutUrl).origin !== "https://checkout.stripe.com") {
        throw new Error(data.error || "Could not open Stripe Checkout.");
      }
      if (tab.closed) return;
      setSession(data.sessionId);
      setNotice("Finish payment in the Stripe tab, then return here. Your balance will update automatically.");
      tab.location.replace(data.checkoutUrl);
    } catch (error) {
      tab.close();
      setNotice(error instanceof Error ? error.message : "Could not open Stripe Checkout.");
    } finally {
      setBusy(null);
    }
  }

  return { checkoutBusy, checkoutNotice, startCheckout };
}
