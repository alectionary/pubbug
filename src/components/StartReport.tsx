"use client";
import { useState } from "react";
import type { Draft } from "@/lib/proof";

export function StartReport({ doi = "", excerpt, assumption, proof }: Pick<Draft, "excerpt" | "assumption" | "proof"> & { doi?: string }) {
  const [failed, setFailed] = useState(false);
  function prepare() {
    try {
      const draft: Draft = { doi, location: "", excerpt, assumption, proof, agent: "" };
      sessionStorage.setItem("pubbug_calculation_transfer", JSON.stringify(draft));
      window.location.assign("/contribute#calculation");
    } catch {
      setFailed(true);
    }
  }
  return (
    <div>
      <button type="button" className="run" onClick={prepare}>Start a report</button>
      {failed && <p role="alert">This browser couldn’t save the calculation. <a href="/contribute">Enter it yourself</a>.</p>}
    </div>
  );
}
