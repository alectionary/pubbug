"use client";
import { Stage, type Act } from "../../../vendor/stageshow/stage";
import { Bar, Prompt, Window } from "../../../vendor/stageshow/window";
import "./script-stage.css";

type Phase = "ready" | "running" | "verified";

type Scene = {
  phase: Phase;
  step: number;
};

const initial: Scene = { phase: "ready", step: 2 };
const poster: Scene = { phase: "verified", step: 5 };
const compact = { below: 500, width: 358, height: 324 };

const wideLines = [
  { id: "sha", label: "sha256", value: "71508eb0…d57f", note: "verified", tone: "ok" as const },
  { id: "colB", label: "col B", value: "20 / 20", note: "shift +1: 0", tone: "ok" as const },
  { id: "colG", label: "col G", value: "20 / 20", note: "shift +1: 0", tone: "ok" as const },
  { id: "colH", label: "col H", value: "20 / 20", note: "shift +1: 0", tone: "ok" as const },
  { id: "colI", label: "col I", value: "20 / 20", note: "shift +1: 0", tone: "ok" as const },
] as const;

const compactLines = [
  { id: "sha", label: "sha256", value: "71508eb0…", note: "verified", tone: "ok" as const },
  { id: "colB", label: "col B", value: "20 / 20", note: "shift: 0", tone: "ok" as const },
  { id: "colG", label: "col G", value: "20 / 20", note: "shift: 0", tone: "ok" as const },
  { id: "colHI", label: "col H–I", value: "40 / 40", note: "shift: 0", tone: "ok" as const },
] as const;

const fillerLines = [
  { id: "f1", w1: 42, w2: 88, w3: 54 },
  { id: "f2", w1: 36, w2: 74, w3: 48 },
  { id: "f3", w1: 46, w2: 82, w3: 52 },
  { id: "f4", w1: 38, w2: 68, w3: 44 },
] as const;

async function script(a: Act<Scene>) {
  a.mark("open");
  await a.wait(550);
  await a.set({ phase: "running", step: 3 });
  a.mark("running");
  await a.wait(300);
  await a.set({ step: 4 });
  await a.wait(300);
  await a.set({ phase: "verified", step: 5 });
  a.mark("verified");
  await a.wait(1000);
}

export default function ScriptDemo() {
  return (
    <Stage
      width={548}
      height={340}
      compact={compact}
      initial={initial}
      poster={poster}
      script={script}
      play="once"
      greys="cool"
      fidelity="standard"
      className="sc-stage"
    >
      {(s, _rect, layout) => {
        const narrow = layout === "compact";
        const lines = narrow ? compactLines : wideLines;
        return (
          <>
            <Window chrome="terminal" title="recheck-reports.py" className="sc-term-win">
              <div className="sc-term-inner">
                <Prompt path="~/audit">
                  {narrow ? "python3 recheck.py" : "python3 recheck-reports.py"}
                </Prompt>
                <div className="sc-lines">
                  {lines.map((line, idx) => {
                    const shown = idx === 0 ? s.step >= 1 : s.step >= idx + 1;
                    return (
                      <div key={line.id} className="sc-line" data-show={shown}>
                        <span className="sc-key">{line.label}</span>
                        <span className="sc-val">{line.value}</span>
                        <span className="sc-ok">{line.note}</span>
                      </div>
                    );
                  })}
                  {fillerLines.map((bar) => (
                    <div key={bar.id} className="sc-line sc-line-filler">
                      <Bar w={bar.w1} h={6} r={3} tone={3} />
                      <Bar w={bar.w2} h={6} r={3} tone={2} />
                      <Bar w={bar.w3} h={6} r={3} tone={2} />
                    </div>
                  ))}
                </div>
              </div>
            </Window>

            <div className="sc-card" data-phase={s.phase}>
              <div className="sc-card-layer" data-active={s.phase !== "verified"}>
                <div className="sc-card-kicker">Source file check</div>
                <div className="sc-card-lead">PMC11718251.1 · Fig.6</div>
                <div className="sc-card-meta">Verifying SHA-256 &amp; seed 834</div>
              </div>
              <div className="sc-card-layer" data-active={s.phase === "verified"}>
                <div className="sc-card-kicker sc-card-kicker-ok">SHA-256 verified</div>
                <div className="sc-card-metric">
                  <span className="sc-card-num">4 / 4</span>
                  <span className="sc-card-unit">columns matched</span>
                </div>
                <div className="sc-card-meta">Rotated +1 row: 0 / 80</div>
              </div>
            </div>
          </>
        );
      }}
    </Stage>
  );
}
