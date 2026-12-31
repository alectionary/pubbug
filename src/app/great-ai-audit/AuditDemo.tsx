"use client";
import { CircleAlert, CircleCheck, LoaderCircle, Play } from "lucide-react";
import { Stage, type Act } from "../../../vendor/stageshow/stage";
import { Bar, Window } from "../../../vendor/stageshow/window";
import "./audit-stage.css";

export type AuditDemoVariant = "wood" | "flies" | "engineering";

type Phase = "idle" | "checking" | "verified";

type Scene = {
  phase: Phase;
  row: number;
};

type DemoRow = {
  n: string;
  c1: string;
  c2: string;
  c3: string;
  filler: number;
};

type DemoSpec = {
  url: string;
  file: string;
  sub: string;
  cols: readonly [string, string, string, string];
  rows: readonly DemoRow[];
  idleLabel: string;
  doneLabel: string;
  doneTone: "ok" | "warn";
  leadKicker: string;
  leadTitle: string;
  leadMeta: string;
  checkingMeta: string;
  doneNum: string;
  doneUnit: string;
  doneMeta: string;
};

const demos: Record<AuditDemoVariant, DemoSpec> = {
  wood: {
    url: "pubbug.org/paper/PMC11718251",
    file: "Fig.6 · Wood strength",
    sub: "Seed 834 · rows 3–22",
    cols: ["Row", "Col G", "Col H", "Col I"],
    rows: [
      { n: "3", c1: "364.20", c2: "213.41", c3: "50.62", filler: 42 },
      { n: "4", c1: "416.39", c2: "317.78", c3: "73.24", filler: 36 },
      { n: "5", c1: "358.90", c2: "202.81", c3: "48.33", filler: 46 },
    ],
    idleLabel: "Run check",
    doneLabel: "80/80 match",
    doneTone: "ok",
    leadKicker: "External reports",
    leadTitle: "3 audits · Seed 834",
    leadMeta: "Audit Science, Blacklight, Metascience",
    checkingMeta: "Testing RandomState(834)…",
    doneNum: "80 / 80",
    doneUnit: "cells matched",
    doneMeta: "Shift +1 row: 0 / 80",
  },
  flies: {
    url: "pubbug.org/paper/PMC11116528",
    file: "Fig.4b · Fruit flies",
    sub: "Rows 18–29 = 30–41",
    cols: ["Set", "Rows", "Median", "Distinct"],
    rows: [
      { n: "All", c1: "47", c2: "102.03", c3: "35", filler: 42 },
      { n: "Dup", c1: "12", c2: "repeat", c3: "B30–41", filler: 36 },
      { n: "Net", c1: "35", c2: "102.03", c3: "35", filler: 46 },
    ],
    idleLabel: "Drop copy",
    doneLabel: "Same median",
    doneTone: "ok",
    leadKicker: "Metascience Obs.",
    leadTitle: "12 repeated readings",
    leadMeta: "B18:B29 copied into B30:B41",
    checkingMeta: "Recomputing median (n=35)…",
    doneNum: "102.03",
    doneUnit: "unchanged median",
    doneMeta: "47 vs 35 rows: 102.033597",
  },
  engineering: {
    url: "pubbug.org/paper/PMC13385652",
    file: "Table 3 · Student survey",
    sub: "312 responses · Q1–Q4",
    cols: ["Item", "File", "Table 3", "Gap"],
    rows: [
      { n: "Q1–4", c1: "3.64", c2: "4.17", c3: "−0.53", filler: 42 },
      { n: "Max", c1: "3.71", c2: "4.17", c3: "−0.46", filler: 36 },
      { n: "GPA", c1: "1,538", c2: "seed 42", c3: "100%", filler: 46 },
    ],
    idleLabel: "Check mean",
    doneLabel: "−0.53 gap",
    doneTone: "warn",
    leadKicker: "Audit Science",
    leadTitle: "Seed 42 + Table 3",
    leadMeta: "1,538 grades · 4,056 answers",
    checkingMeta: "Averaging Q1–Q4 (n=312)…",
    doneNum: "3.64",
    doneUnit: "vs 4.17 printed",
    doneMeta: "Max single item: 3.712",
  },
};

const initial: Scene = { phase: "idle", row: -1 };
const poster: Scene = { phase: "verified", row: 3 };
const compact = { below: 500, width: 358, height: 324 };
const cursor = { at: "rest", ripple: true };

const fillerRows = [
  { id: "r6", cols: [38, 44, 34, 40] },
  { id: "r7", cols: [44, 38, 40, 34] },
  { id: "r8", cols: [34, 42, 36, 42] },
] as const;

const sidebarBars = [
  { id: "s1", w: 52, active: false },
  { id: "s2", w: 62, active: true },
  { id: "s3", w: 46, active: false },
  { id: "s4", w: 58, active: false },
  { id: "s5", w: 42, active: false },
] as const;

const sidebarBottomBars = [
  { id: "b1", w: 56 },
  { id: "b2", w: 44 },
  { id: "b3", w: 64 },
  { id: "b4", w: 48 },
  { id: "b5", w: 54 },
  { id: "b6", w: 40 },
] as const;

async function script(a: Act<Scene>) {
  a.mark("open");
  await a.wait(600);
  await a.move({ at: "run", x: 0.84, y: 0.56 });
  await a.wait(120);
  await a.click();
  await a.set({ phase: "checking", row: 0 });
  a.mark("checking");
  await a.move("rest");
  await a.wait(260);
  await a.set({ row: 1 });
  await a.wait(260);
  await a.set({ row: 2 });
  await a.wait(300);
  await a.set({ phase: "verified", row: 3 });
  a.mark("verified");
  await a.wait(900);
}

export default function AuditDemo({
  variant = "wood",
}: {
  variant?: AuditDemoVariant;
}) {
  const spec = demos[variant];
  const DoneIcon = spec.doneTone === "warn" ? CircleAlert : CircleCheck;
  const buttons: ReadonlyArray<{
    phase: Phase;
    Icon: typeof Play;
    label: string;
  }> = [
    { phase: "idle", Icon: Play, label: spec.idleLabel },
    { phase: "checking", Icon: LoaderCircle, label: "Checking…" },
    { phase: "verified", Icon: DoneIcon, label: spec.doneLabel },
  ];

  return (
    <Stage
      width={548}
      height={340}
      compact={compact}
      initial={initial}
      poster={poster}
      script={script}
      play="once"
      cursor={cursor}
      greys="cool"
      fidelity="realistic"
      className="ga-stage"
    >
      {(s, _rect, layout) => {
        const narrow = layout === "compact";
        return (
          <>
            <Window url={spec.url} urlShape="pill" className="ga-win">
              <div className="ga-shell">
                {!narrow && (
                  <aside className="ga-side" aria-hidden="true">
                    <Bar w={22} h={22} r={6} tone={4} style={{ marginBottom: 14 }} />
                    {sidebarBars.map((bar) => (
                      <Bar key={bar.id} w={bar.w} h={7} r={3} tone={bar.active ? 4 : 2} />
                    ))}
                    <span className="ga-side-sep" />
                    {sidebarBottomBars.map((bar) => (
                      <Bar key={bar.id} w={bar.w} h={7} r={3} tone={2} />
                    ))}
                  </aside>
                )}
                <div className="ga-main">
                  <div className="ga-head">
                    <div className="ga-ident">
                      <div className="ga-file">{spec.file}</div>
                      <div className="ga-sub">{spec.sub}</div>
                    </div>
                    <div
                      className="ga-btn"
                      data-target="run"
                      data-cursor="hand"
                      data-phase={s.phase}
                      data-tone={spec.doneTone}
                    >
                      {buttons.map(({ phase, Icon, label }) => (
                        <span key={phase} className="ga-btn-slot" data-active={s.phase === phase}>
                          <Icon size={14} strokeWidth={2} />
                          <span>{label}</span>
                        </span>
                      ))}
                    </div>
                  </div>
                  <div className="ga-grid" data-phase={s.phase} data-tone={spec.doneTone}>
                    <div className="ga-row ga-row-head">
                      <span>{spec.cols[0]}</span>
                      <span>{spec.cols[1]}</span>
                      <span>{spec.cols[2]}</span>
                      {!narrow && <span>{spec.cols[3]}</span>}
                      <span className="ga-filler-col"><Bar w={28} h={6} r={3} tone={3} /></span>
                    </div>
                    {spec.rows.map((r, idx) => {
                      const active = s.phase === "checking" && s.row === idx;
                      const matched =
                        s.phase === "verified" || (s.phase === "checking" && s.row > idx);
                      return (
                        <div
                          key={r.n}
                          className="ga-row"
                          data-active={active || undefined}
                          data-matched={matched || undefined}
                        >
                          <span className="ga-rownum">{r.n}</span>
                          <span className="ga-val">{r.c1}</span>
                          <span className="ga-val">{r.c2}</span>
                          {!narrow && <span className="ga-val">{r.c3}</span>}
                          <span className="ga-filler-col">
                            <Bar w={r.filler} h={6} r={3} tone={2} />
                          </span>
                        </div>
                      );
                    })}
                    {fillerRows.map((filler) => (
                      <div key={filler.id} className="ga-row ga-row-filler">
                        <Bar w={14} h={6} r={3} tone={2} />
                        <Bar w={filler.cols[0]} h={6} r={3} tone={2} />
                        <Bar w={filler.cols[1]} h={6} r={3} tone={2} />
                        {!narrow && <Bar w={filler.cols[2]} h={6} r={3} tone={2} />}
                        <span className="ga-filler-col">
                          <Bar w={filler.cols[3]} h={6} r={3} tone={1} />
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </Window>

            <div className="ga-card" data-phase={s.phase} data-tone={spec.doneTone}>
              <div className="ga-card-layer" data-active={s.phase === "idle"}>
                <div className="ga-card-kicker">{spec.leadKicker}</div>
                <div className="ga-card-lead">{spec.leadTitle}</div>
                <div className="ga-card-meta">{spec.leadMeta}</div>
              </div>
              <div className="ga-card-layer" data-active={s.phase === "checking"}>
                <div className="ga-card-kicker">{spec.leadKicker}</div>
                <div className="ga-card-lead">{spec.leadTitle}</div>
                <div className="ga-card-meta">{spec.checkingMeta}</div>
              </div>
              <div className="ga-card-layer" data-active={s.phase === "verified"}>
                <div className="ga-card-kicker ga-card-kicker-ok">PubBug recheck</div>
                <div className="ga-card-metric">
                  <span className="ga-card-num">{spec.doneNum}</span>
                  <span className="ga-card-unit">{spec.doneUnit}</span>
                </div>
                <div className="ga-card-meta">{spec.doneMeta}</div>
              </div>
            </div>

            <span className="ga-rest" data-target="rest" aria-hidden="true" />
          </>
        );
      }}
    </Stage>
  );
}
