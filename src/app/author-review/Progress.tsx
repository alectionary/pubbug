import { useEffect, useState } from "react";
import { Check, LoaderCircle } from "lucide-react";

import s from "./review.module.css";

const work = [
  "Reading the paper and checking statistics",
  "Testing methods and reconstructing results",
  "Tracing claims and recalculating reported numbers",
  "Testing what could change the result",
  "Looking for evidence that answers each concern",
  "Verifying the final assessment",
  "Anticipating follow-up questions",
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
  const reading = /^Reading (\d+) of/.exec(label);
  const step = label.startsWith("Anticipating")
    ? 6
    : label.startsWith("Checking objections")
      ? 5
      : reading
        ? Number(reading[1]) === 8
          ? 4
          : Math.floor((Number(reading[1]) - 1) / 2)
        : -1;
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
            Step {step + 1} of {work.length} · Keep this tab open. You can retry
            interrupted readings here.
          </small>
        </>
      )}
    </div>
  );
}
