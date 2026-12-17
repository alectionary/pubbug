"use client";

import { ArrowBigDown, ArrowBigUp } from "lucide-react";
import { useState } from "react";
import type { IdeaVoteResult } from "@/lib/ideas";

interface IdeaVoteControlProps {
  ideaId: number;
  commentId?: number | undefined;
  initialScore: number;
  initialChoice: number;
  layout?: "rail" | "inline" | undefined;
  onUpdated?: ((result: IdeaVoteResult) => void) | undefined;
}

export function IdeaVoteControl({
  ideaId,
  commentId,
  initialScore,
  initialChoice,
  layout = "rail",
  onUpdated,
}: IdeaVoteControlProps) {
  const [score, setScore] = useState(initialScore);
  const [choice, setChoice] = useState(initialChoice);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function cast(direction: 1 | -1) {
    if (busy) return;
    const prevScore = score;
    const prevChoice = choice;
    const nextValue: -1 | 0 | 1 = prevChoice === direction ? 0 : direction;
    const delta = nextValue - prevChoice;

    setScore(prevScore + delta);
    setChoice(nextValue);
    setBusy(true);
    setError("");

    try {
      const res = await fetch(`/api/ideas/${ideaId}/vote`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          commentId !== undefined
            ? { value: nextValue, commentId }
            : { value: nextValue },
        ),
      });
      const data = (await res.json()) as Partial<IdeaVoteResult> & {
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error || "Vote failed.");
      }
      if (typeof data.score === "number" && typeof data.value === "number") {
        setScore(data.score);
        setChoice(data.value);
        onUpdated?.(data as IdeaVoteResult);
      }
    } catch (err) {
      setScore(prevScore);
      setChoice(prevChoice);
      setError(err instanceof Error ? err.message : "Vote failed.");
    } finally {
      setBusy(false);
    }
  }

  const label = commentId
    ? `Votes for comment ${commentId}`
    : `Votes for idea #${ideaId}`;
  const iconSize = layout === "rail" ? 19 : 16;

  return (
    <div
      className={
        layout === "rail"
          ? "idea-vote-rail"
          : "idea-vote-inline"
      }
      data-choice={choice === 1 ? "up" : choice === -1 ? "down" : "none"}
      role="group"
      aria-label={label}
    >
      <button
        type="button"
        className="idea-vote-btn idea-vote-up"
        aria-label="Upvote"
        aria-pressed={choice === 1}
        disabled={busy}
        onClick={() => void cast(1)}
      >
        <ArrowBigUp size={iconSize} strokeWidth={2} aria-hidden="true" />
      </button>
      <output className="idea-vote-score" aria-label="Score">
        {score}
      </output>
      <button
        type="button"
        className="idea-vote-btn idea-vote-down"
        aria-label="Downvote"
        aria-pressed={choice === -1}
        disabled={busy}
        onClick={() => void cast(-1)}
      >
        <ArrowBigDown size={iconSize} strokeWidth={2} aria-hidden="true" />
      </button>
      {error && (
        <span className="idea-vote-err" role="status">
          {error}
        </span>
      )}
    </div>
  );
}
