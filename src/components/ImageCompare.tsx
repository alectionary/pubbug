"use client";

import {
  ArrowRight,
  ExternalLink,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
} from "lucide-react";
import {
  useEffect,
  useId,
  useState,
  useSyncExternalStore,
  type ChangeEvent,
  type KeyboardEvent,
} from "react";
import styles from "./ImageCompare.module.css";

export type ImageCompareProps = {
  panelALabel: string;
  panelBLabel: string;
  panelAUrl?: string | null | undefined;
  panelBUrl?: string | null | undefined;
  caption?: string | null | undefined;
  metric?: string | null | undefined;
  sourceUrl?: string | null | undefined;
  location?: string | null | undefined;
};

type CompareMode = "side" | "overlay" | "blink";

type LocalImage = {
  url: string;
  name: string;
};

const COMPARE_MODES: readonly { id: CompareMode; label: string }[] = [
  { id: "side", label: "Side-by-side" },
  { id: "overlay", label: "Fade overlay" },
  { id: "blink", label: "Blink" },
];

function cleanText(value: string | null | undefined): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)";

function subscribeReducedMotion(onStoreChange: () => void): () => void {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return () => {};
  }
  const query = window.matchMedia(REDUCED_MOTION_QUERY);
  query.addEventListener("change", onStoreChange);
  return () => {
    query.removeEventListener("change", onStoreChange);
  };
}

function getReducedMotionSnapshot(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return false;
  }
  return window.matchMedia(REDUCED_MOTION_QUERY).matches;
}

function getReducedMotionServerSnapshot(): boolean {
  return false;
}

export function ImageCompare({
  panelALabel,
  panelBLabel,
  panelAUrl,
  panelBUrl,
  caption,
  metric,
  sourceUrl,
  location,
}: ImageCompareProps) {
  const baseId = useId();
  const [mode, setMode] = useState<CompareMode>("side");
  const [opacity, setOpacity] = useState(50);
  const [blinkPanel, setBlinkPanel] = useState<"A" | "B">("A");
  const [blinkPaused, setBlinkPaused] = useState(false);
  const prefersReducedMotion = useSyncExternalStore(
    subscribeReducedMotion,
    getReducedMotionSnapshot,
    getReducedMotionServerSnapshot,
  );
  const [localA, setLocalA] = useState<LocalImage | null>(null);
  const [localB, setLocalB] = useState<LocalImage | null>(null);

  const remoteA = cleanText(panelAUrl);
  const remoteB = cleanText(panelBUrl);
  const effectiveA = remoteA ?? localA?.url ?? null;
  const effectiveB = remoteB ?? localB?.url ?? null;
  const hasBothImages = effectiveA !== null && effectiveB !== null;
  const hasLocalImages = localA !== null || localB !== null;

  const cleanCaption = cleanText(caption);
  const cleanMetric = cleanText(metric);
  const cleanSourceUrl = cleanText(sourceUrl);
  const cleanLocation = cleanText(location);

  useEffect(() => {
    const url = localA?.url;
    return () => {
      if (url) URL.revokeObjectURL(url);
    };
  }, [localA?.url]);

  useEffect(() => {
    const url = localB?.url;
    return () => {
      if (url) URL.revokeObjectURL(url);
    };
  }, [localB?.url]);

  useEffect(() => {
    if (
      mode !== "blink" ||
      !hasBothImages ||
      prefersReducedMotion ||
      blinkPaused
    ) {
      return;
    }
    const timer = window.setInterval(() => {
      setBlinkPanel((current) => (current === "A" ? "B" : "A"));
    }, 650);
    return () => {
      window.clearInterval(timer);
    };
  }, [mode, hasBothImages, prefersReducedMotion, blinkPaused]);

  function handleFileChange(
    slot: "A" | "B",
    event: ChangeEvent<HTMLInputElement>,
  ) {
    const file = event.target.files?.[0];
    if (!file) return;
    const next: LocalImage = {
      url: URL.createObjectURL(file),
      name: file.name,
    };
    if (slot === "A") {
      setLocalA(next);
    } else {
      setLocalB(next);
    }
  }

  function handleTabKeyDown(
    event: KeyboardEvent<HTMLButtonElement>,
    index: number,
  ) {
    let nextIndex = index;
    if (event.key === "ArrowRight") {
      nextIndex = (index + 1) % COMPARE_MODES.length;
    } else if (event.key === "ArrowLeft") {
      nextIndex = (index - 1 + COMPARE_MODES.length) % COMPARE_MODES.length;
    } else if (event.key === "Home") {
      nextIndex = 0;
    } else if (event.key === "End") {
      nextIndex = COMPARE_MODES.length - 1;
    } else {
      return;
    }
    event.preventDefault();
    const target = COMPARE_MODES[nextIndex];
    if (target) {
      setMode(target.id);
    }
  }

  const sliderId = `${baseId}-overlay-opacity`;
  const inputAId = `${baseId}-local-a`;
  const inputBId = `${baseId}-local-b`;
  const activeTabId = `${baseId}-tab-${mode}`;
  const tabPanelId = `${baseId}-panel`;

  return (
    <section
      className={styles.root}
      aria-label={
        cleanLocation
          ? `Figure comparison for ${cleanLocation}`
          : "Figure panel comparison"
      }
    >
      <div className={styles.header}>
        <div className={styles.headerMeta}>
          <span className={styles.kicker}>Figure compare</span>
          <span className={styles.location}>
            {cleanLocation ?? `${panelALabel} vs ${panelBLabel}`}
          </span>
          {cleanMetric && (
            <span className={styles.metricBadge}>{cleanMetric}</span>
          )}
        </div>

        {hasBothImages && (
          <div
            role="tablist"
            aria-label="Image comparison mode"
            className={styles.tablist}
          >
            {COMPARE_MODES.map((item, index) => {
              const selected = mode === item.id;
              return (
                <button
                  key={item.id}
                  id={`${baseId}-tab-${item.id}`}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  aria-controls={tabPanelId}
                  tabIndex={selected ? 0 : -1}
                  className={
                    selected
                      ? `${styles.tabBtn} ${styles.tabBtnActive}`
                      : styles.tabBtn
                  }
                  onClick={() => setMode(item.id)}
                  onKeyDown={(event) => handleTabKeyDown(event, index)}
                >
                  {item.label}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {cleanCaption && (
        <p className={styles.caption}>
          <strong>What to look for:</strong> {cleanCaption}
        </p>
      )}

      {hasBothImages ? (
        <div
          id={tabPanelId}
          role="tabpanel"
          aria-labelledby={activeTabId}
          className={styles.stage}
        >
          {mode === "side" && (
            <div className={styles.sideGrid}>
              <figure className={styles.panelFigure}>
                <div className={styles.panelFrame}>
                  <img
                    src={effectiveA}
                    alt={panelALabel}
                    className={styles.panelImg}
                  />
                </div>
                <figcaption className={styles.panelCaption}>
                  <span className={styles.panelTag}>A</span>
                  <span>{panelALabel}</span>
                </figcaption>
              </figure>

              <figure className={styles.panelFigure}>
                <div className={styles.panelFrame}>
                  <img
                    src={effectiveB}
                    alt={panelBLabel}
                    className={styles.panelImg}
                  />
                </div>
                <figcaption className={styles.panelCaption}>
                  <span className={styles.panelTag}>B</span>
                  <span>{panelBLabel}</span>
                </figcaption>
              </figure>
            </div>
          )}

          {mode === "overlay" && (
            <div className={styles.overlayWrap}>
              <div className={styles.overlayStage}>
                <img
                  src={effectiveA}
                  alt={panelALabel}
                  className={styles.overlayBaseImg}
                />
                <img
                  src={effectiveB}
                  alt={panelBLabel}
                  className={styles.overlayTopImg}
                  style={{ opacity: opacity / 100 }}
                />
              </div>

              <div className={styles.sliderBar}>
                <div className={styles.sliderLabelRow}>
                  <label htmlFor={sliderId} className={styles.sliderLabel}>
                    Overlay blend between {panelALabel} and {panelBLabel}
                  </label>
                  <span className={styles.sliderReadout}>{opacity}%</span>
                </div>
                <div className={styles.sliderTrackRow}>
                  <span className={styles.sliderEndLabel}>{panelALabel}</span>
                  <input
                    id={sliderId}
                    type="range"
                    min={0}
                    max={100}
                    step={1}
                    value={opacity}
                    aria-valuetext={`${opacity}% ${panelBLabel}`}
                    className={styles.rangeInput}
                    onChange={(event) => setOpacity(Number(event.target.value))}
                  />
                  <span className={styles.sliderEndLabel}>{panelBLabel}</span>
                </div>
              </div>
            </div>
          )}

          {mode === "blink" && (
            <div className={styles.blinkWrap}>
              <div className={styles.blinkStage}>
                <img
                  src={blinkPanel === "A" ? effectiveA : effectiveB}
                  alt={blinkPanel === "A" ? panelALabel : panelBLabel}
                  className={styles.overlayBaseImg}
                />
                <span className={styles.blinkBadge}>
                  Panel {blinkPanel} ·{" "}
                  {blinkPanel === "A" ? panelALabel : panelBLabel}
                </span>
              </div>

              <div className={styles.blinkControls}>
                <div className={styles.blinkButtons}>
                  {prefersReducedMotion ? (
                    <button
                      type="button"
                      className={styles.controlBtn}
                      onClick={() =>
                        setBlinkPanel((current) =>
                          current === "A" ? "B" : "A",
                        )
                      }
                    >
                      <RefreshCw size={13} aria-hidden="true" /> Flip panel
                    </button>
                  ) : (
                    <>
                      <button
                        type="button"
                        className={styles.controlBtn}
                        onClick={() => setBlinkPaused((paused) => !paused)}
                      >
                        {blinkPaused ? (
                          <>
                            <Play size={13} aria-hidden="true" /> Resume blink
                          </>
                        ) : (
                          <>
                            <Pause size={13} aria-hidden="true" /> Pause blink
                          </>
                        )}
                      </button>
                      <button
                        type="button"
                        className={styles.controlBtn}
                        onClick={() =>
                          setBlinkPanel((current) =>
                            current === "A" ? "B" : "A",
                          )
                        }
                      >
                        <RefreshCw size={13} aria-hidden="true" /> Flip panel
                      </button>
                    </>
                  )}
                </div>

                <span className={styles.blinkStatus}>
                  {prefersReducedMotion
                    ? "Reduced motion active · manual flip"
                    : blinkPaused
                      ? "Paused · manual flip ready"
                      : "Alternating every 650ms"}
                </span>
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className={styles.fallback}>
          <p className={styles.fallbackLead}>
            <strong>Compare crops locally:</strong> publisher figure files are
            not hotlinked here. Select two image crops for{" "}
            <strong>{panelALabel}</strong> and <strong>{panelBLabel}</strong> to
            activate Side-by-side, Fade overlay, and Blink right in this card.
          </p>

          <div className={styles.pickerGrid}>
            <div
              className={
                effectiveA
                  ? `${styles.pickerCard} ${styles.pickerCardReady}`
                  : styles.pickerCard
              }
            >
              <label htmlFor={inputAId} className={styles.pickerLabel}>
                <span className={styles.panelTag}>A</span>
                <span>{panelALabel}</span>
              </label>
              <input
                id={inputAId}
                type="file"
                accept="image/*"
                className={styles.pickerInput}
                onChange={(event) => handleFileChange("A", event)}
              />
              {localA && (
                <span className={styles.pickerMeta}>Loaded: {localA.name}</span>
              )}
              {!localA && remoteA && (
                <span className={styles.pickerMeta}>Linked image ready</span>
              )}
            </div>

            <div
              className={
                effectiveB
                  ? `${styles.pickerCard} ${styles.pickerCardReady}`
                  : styles.pickerCard
              }
            >
              <label htmlFor={inputBId} className={styles.pickerLabel}>
                <span className={styles.panelTag}>B</span>
                <span>{panelBLabel}</span>
              </label>
              <input
                id={inputBId}
                type="file"
                accept="image/*"
                className={styles.pickerInput}
                onChange={(event) => handleFileChange("B", event)}
              />
              {localB && (
                <span className={styles.pickerMeta}>Loaded: {localB.name}</span>
              )}
              {!localB && remoteB && (
                <span className={styles.pickerMeta}>Linked image ready</span>
              )}
            </div>
          </div>
        </div>
      )}

      <div className={styles.footerBar}>
        <div className={styles.footerLinks}>
          {cleanSourceUrl && (
            <a
              href={cleanSourceUrl}
              target="_blank"
              rel="noopener noreferrer"
              className={styles.footerLink}
            >
              Open published figure <ExternalLink size={12} aria-hidden="true" />
            </a>
          )}
          <a href="/lab" className={styles.footerLink}>
            Open Forensic Lab <ArrowRight size={12} aria-hidden="true" />
          </a>
        </div>

        <div className={styles.footerLinks}>
          {hasLocalImages && (
            <button
              type="button"
              className={styles.clearBtn}
              onClick={() => {
                setLocalA(null);
                setLocalB(null);
              }}
            >
              <RotateCcw size={12} aria-hidden="true" /> Clear local crops
            </button>
          )}
          <span className={styles.privacyNote}>
            Zero upload · stays in browser memory
          </span>
        </div>
      </div>
    </section>
  );
}
