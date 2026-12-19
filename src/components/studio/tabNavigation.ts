import type { KeyboardEvent } from "react";

export function moveBetweenTabs(event: KeyboardEvent<HTMLElement>) {
  if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
  const tabs = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]:not(:disabled)'));
  const current = tabs.findIndex(tab => tab === event.target);
  if (current < 0) return;
  const target = event.key === "ArrowRight" ? (current + 1) % tabs.length :
    event.key === "ArrowLeft" ? (current + tabs.length - 1) % tabs.length :
    event.key === "Home" ? 0 : event.key === "End" ? tabs.length - 1 : -1;
  if (target < 0) return;
  event.preventDefault();
  tabs[target]?.focus();
  tabs[target]?.click();
}
