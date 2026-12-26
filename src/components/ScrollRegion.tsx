"use client";

import type { ReactNode } from "react";

function observeOverflow(target: HTMLDivElement | null) {
  if (!target) return;
  const observer = new ResizeObserver(() => {
    if (target.scrollWidth > target.clientWidth || target.scrollHeight > target.clientHeight) {
      target.tabIndex = 0;
    } else {
      target.removeAttribute("tabindex");
    }
  });
  observer.observe(target);
  if (target.firstElementChild) observer.observe(target.firstElementChild);
  return () => observer.disconnect();
}

export function ScrollRegion({ label, className, children }: {
  label: string;
  className: string | undefined;
  children: ReactNode;
}) {
  return (
    <div className={className} role="region" aria-label={label} ref={observeOverflow}>
      {children}
    </div>
  );
}
