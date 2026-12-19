import { useEffect, useState } from "react";
import { Check, LoaderCircle } from "lucide-react";
import { roles } from "@/lib/author-review";
import s from "./review.module.css";

const work = [
  "Checking the numbers",
  "Reading the methods",
  "Reconstructing the results",
  "Checking the references",
  "Testing other explanations",
  "Comparing claims across sections",
  "Checking submission requirements",
  "Verifying concerns against the manuscript",
];
export default function Progress({
  label,
  stop,
}: {
  label: string;
  stop: () => void;
}) {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    const start = Date.now();
    const timer = setInterval(
      () => setSeconds(Math.floor((Date.now() - start) / 1000)),
      1000,
    );
    return () => clearInterval(timer);
  }, []);
  const reading = Object.keys(roles).findIndex((role) =>
    label.endsWith("· " + role),
  );
  const step = label.startsWith("Checking objections") ? 7 : reading;
  return (
    <div className={s.progress}>
      <div>
        <LoaderCircle className={s.spinner} size={19} />
        <strong role="status">{work[step] ?? label}</strong>
        <time>
          {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")}
        </time>
        <button className={s.soft} onClick={stop}>
          Stop
        </button>
      </div>
      {step >= 0 && (
        <>
          <div className={s.steps}>
            {work.map((job, n) => (
              <span
                key={job}
                title={job}
                data-step={n < step ? "done" : n === step ? "current" : "next"}
              >
                {n < step && <Check size={12} />}
              </span>
            ))}
          </div>
          <small>
            Step {step + 1} of 8 · Keep this tab open. You can retry interrupted
            readings here.
          </small>
        </>
      )}
    </div>
  );
}
