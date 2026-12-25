"use client";
import { useId, useState } from "react";
import { RotateCcw } from "lucide-react";
import { Stage, type Act } from "../../vendor/stageshow/stage";
import { Window } from "../../vendor/stageshow/window";
import type { BlotStageData } from "@/lib/domain/blot-stage";
import s from "./BlotStage.module.css";

type Beat = { step: number };
const initial: Beat = { step: 0 };
const poster: Beat = { step: 3 };
const cursor = { at: "fit", ripple: true };
const compact = { below: 550, width: 340, height: 392 };

async function walk(a: Act<Beat>) {
  await a.wait(900);
  await a.move("fit");
  await a.click();
  await a.set({ step: 1 });
  await a.wait(1700);
  await a.move("score");
  await a.click();
  await a.set({ step: 2 });
  await a.wait(1900);
  await a.move("control");
  await a.click();
  await a.set({ step: 3 });
  await a.wait(3200);
}

export function BlotStage({ stage }: { stage: BlotStageData }) {
  const [take, replay] = useState(0);
  const [blend, setBlend] = useState(50);
  const sliderId = useId();
  const src = `/films/${stage.slug}/source.jpg`;

  return (
    <figure className={s.show} aria-label="Western blot alignment walkthrough">
      <div aria-hidden="true">
        <Stage
          width={680}
          height={318}
          compact={compact}
          key={take}
          initial={initial}
          poster={poster}
          script={walk}
          cursor={cursor}
          play="once"
          greys="cool"
          fidelity="realistic"
        >
          {({ step }, _, layout) => (
            <Window
              title="Western blot alignment check"
              toolbar={<span className={s.figBadge}>{stage.figures}</span>}
              className={s.win ?? ""}
            >
              <div className={s.canvas} data-step={step} data-size={layout}>
                <div className={s.stripPanel}>
                  <div className={s.stripHead}>
                    <span className={s.tagA}>{stage.panelALabel}</span>
                    <span className={s.tagB}>{stage.panelBLabel}</span>
                  </div>
                  <div className={s.viewport} data-target="fit">
                    <div
                      className={s.layerA}
                      style={{ backgroundImage: `url(${src})` }}
                    />
                    <div
                      className={s.layerB}
                      style={{
                        backgroundImage: `url(${src})`,
                        opacity: step === 0 ? 0 : blend / 100,
                      }}
                    />
                    <div className={s.midline} />
                    <span className={s.zoneLeft}>Fit left half</span>
                    <span className={s.zoneRight}>Test right half</span>
                  </div>
                  <div className={s.stripFoot}>
                    <span className={s.opPill}>{stage.transform}</span>
                    <span className={s.blendNote}>
                      Overlay blend {blend}%
                    </span>
                  </div>
                </div>

                <div className={s.metrics}>
                  <div className={s.card} data-target="score" data-lit={step >= 2}>
                    <span className={s.kicker}>Held-out right half</span>
                    <div className={s.row}>
                      <span>Grayscale</span>
                      <strong>{stage.grayscale}</strong>
                    </div>
                    <div className={s.row}>
                      <span>Fine detail</span>
                      <strong>{stage.detail}</strong>
                    </div>
                    <div className={s.row}>
                      <span>Horizontal diff</span>
                      <strong>{stage.hdiff}</strong>
                    </div>
                  </div>

                  <div className={s.controlCard} data-target="control" data-lit={step >= 3}>
                    <span className={s.kicker}>Clean internal control</span>
                    <p className={s.ctrlLabel}>{stage.controlLabel}</p>
                    <div className={s.ctrlScore}>
                      <strong>{stage.controlValue}</strong>
                      <span>{stage.controlMetric}</span>
                    </div>
                  </div>
                </div>
              </div>
            </Window>
          )}
        </Stage>
      </div>
      <figcaption className={s.caption}>
        <span className={s.transcript}>
          {stage.figures}. {stage.panelALabel} compared with {stage.panelBLabel}.{" "}
          {stage.transform}. Held-out right-half scores: grayscale {stage.grayscale},
          fine detail {stage.detail}, horizontal differences {stage.hdiff}.{" "}
          Clean control {stage.controlLabel}: {stage.controlValue} {stage.controlMetric}.
        </span>
        <div className={s.controls}>
          <label htmlFor={sliderId} className={s.sliderLabel}>
            <span>Blend aligned strips ({blend}%)</span>
            <input
              id={sliderId}
              type="range"
              min={0}
              max={100}
              step={1}
              value={blend}
              onChange={(event) => setBlend(Number(event.target.value))}
            />
          </label>
          <button
            type="button"
            className={s.replay}
            onClick={() => replay((t) => t + 1)}
          >
            <RotateCcw size={14} aria-hidden="true" />
            Replay walkthrough
          </button>
        </div>
        <p>{stage.caption}</p>
      </figcaption>
    </figure>
  );
}
