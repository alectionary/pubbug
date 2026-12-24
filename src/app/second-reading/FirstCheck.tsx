"use client";
import { useState } from "react";
import s from "./reading.module.css";

const choices = ["Yes", "No", "I’m unsure"];

export function FirstCheck({source}: {source: string}) {
  const [choice, choose] = useState("");
  return <section className={s.practice} aria-labelledby="first-check">
    <span className={s.kicker}>Try one · 30 seconds</span>
    <h2 id="first-check">Would you trust our calculator?</h2>
    <p>How well can AI spot eye disease? To check these three scores, our calculator needed all three to come from the same predictions.</p>
    <figure>
      <figcaption>How many estimates went into each score?</figcaption>
      {(["Accuracy", "Sensitivity", "Specificity"] as const).map((label, index) => {
        const n = index === 0 ? 11 : 8;
        return <div key={label} className={s.bar}>
          <span>{label}</span>
          <span aria-hidden="true">{Array.from({ length:n }, (_, i) => <i key={i}/>)}</span>
          <strong>{n}</strong>
        </div>;
      })}
      <small><a href={source} target="_blank" rel="noreferrer">Aggarwal et al. · Figures 15–17 (PDF) ↗</a></small>
    </figure>
    <fieldset>
      <legend>Can we safely use the calculator here?</legend>
      <div className={s.choices}>
        {choices.map(label => <button key={label} type="button" className="run" aria-pressed={choice === label} onClick={() => choose(label)}>{label}</button>)}
      </div>
    </fieldset>
    <div aria-live="polite">
      {choice && <div className={s.lesson}>
        <strong>{choice === "Yes" ? "The missing piece is which predictions went into each score." : choice === "No" ? "That’s why we removed the calculator." : "You’d need to see which results the authors combined."}</strong>
        <p>Look for Choi in figure 17. That study contributed to accuracy, but it’s missing from figures 15 and 16. The scores came from different groups of results. Our check couldn’t establish a mistake in the paper.</p>
        <p><a href="/cases/PB-021#revision">See what PubBug withdrew</a> · <a href="#questions">Try a fresh question ↓</a></p>
      </div>}
    </div>
    {!choice && <small>Private practice. Your choice stays on this page.</small>}
  </section>;
}
