"use client";
import { CircleCheck, LoaderCircle, Play } from "lucide-react";
import { Stage, type Act } from "../../../vendor/stageshow/stage";
import { Bar, Window } from "../../../vendor/stageshow/window";
import "./audit-stage.css";

type Phase = "idle" | "checking" | "verified";

type Scene = {
  phase: Phase;
  row: number;
};

const initial: Scene = { phase: "idle", row: -1 };
const poster: Scene = { phase: "verified", row: 3 };
const compact = { below: 500, width: 358, height: 324 };
const cursor = { at: "rest", ripple: true };

const rows = [
  { n: "3", g: "364.20", h: "213.41", i: "50.62", filler: 42 },
  { n: "4", g: "416.39", h: "317.78", i: "73.24", filler: 36 },
  { n: "5", g: "358.90", h: "202.81", i: "48.33", filler: 46 },
] as const;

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

const buttons: ReadonlyArray<{
  phase: Phase;
  Icon: typeof Play;
  label: string;
}> = [
  { phase: "idle", Icon: Play, label: "Run check" },
  { phase: "checking", Icon: LoaderCircle, label: "Checking…" },
  { phase: "verified", Icon: CircleCheck, label: "80/80 match" },
];

async function script(a: Act<Scene>) {
  a.mark("open");
  await a.wait(800);
  await a.move({ at: "run", x: 0.84, y: 0.56 });
  await a.wait(160);
  await a.click();
  await a.set({ phase: "checking", row: 0 });
  a.mark("checking");
  await a.move("rest");
  await a.wait(320);
  await a.set({ row: 1 });
  await a.wait(320);
  await a.set({ row: 2 });
  await a.wait(380);
  await a.set({ phase: "verified", row: 3 });
  a.mark("verified");
  await a.wait(1600);
}

export default function AuditDemo() {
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
            <Window url="pubbug.org/paper/PMC11718251" urlShape="pill" className="ga-win">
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
                      <div className="ga-file">Fig.6 · Wood strength</div>
                      <div className="ga-sub">Seed 834 · rows 3–22</div>
                    </div>
                    <div
                      className="ga-btn"
                      data-target="run"
                      data-cursor="hand"
                      data-phase={s.phase}
                    >
                      {buttons.map(({ phase, Icon, label }) => (
                        <span key={phase} className="ga-btn-slot" data-active={s.phase === phase}>
                          <Icon size={14} strokeWidth={2} />
                          <span>{label}</span>
                        </span>
                      ))}
                    </div>
                  </div>
                  <div className="ga-grid" data-phase={s.phase}>
                    <div className="ga-row ga-row-head">
                      <span>Row</span>
                      <span>Col G</span>
                      <span>Col H</span>
                      {!narrow && <span>Col I</span>}
                      <span className="ga-filler-col"><Bar w={28} h={6} r={3} tone={3} /></span>
                    </div>
                    {rows.map((r, idx) => {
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
                          <span className="ga-val">{r.g}</span>
                          <span className="ga-val">{r.h}</span>
                          {!narrow && <span className="ga-val">{r.i}</span>}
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

            <div className="ga-card" data-phase={s.phase}>
              <div className="ga-card-layer" data-active={s.phase === "idle"}>
                <div className="ga-card-kicker">External reports</div>
                <div className="ga-card-lead">3 audits · Seed 834</div>
                <div className="ga-card-meta">Audit Science, Blacklight, Metascience</div>
              </div>
              <div className="ga-card-layer" data-active={s.phase === "checking"}>
                <div className="ga-card-kicker">External reports</div>
                <div className="ga-card-lead">3 audits · Seed 834</div>
                <div className="ga-card-meta">Testing RandomState(834)…</div>
              </div>
              <div className="ga-card-layer" data-active={s.phase === "verified"}>
                <div className="ga-card-kicker ga-card-kicker-ok">PubBug recheck</div>
                <div className="ga-card-metric">
                  <span className="ga-card-num">80 / 80</span>
                  <span className="ga-card-unit">cells matched</span>
                </div>
                <div className="ga-card-meta">Shift +1 row: 0 / 80</div>
              </div>
            </div>

            <span className="ga-rest" data-target="rest" aria-hidden="true" />
          </>
        );
      }}
    </Stage>
  );
}
