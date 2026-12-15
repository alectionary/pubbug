"use client";
import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";
import { Bug, ChevronDown } from "lucide-react";
import { repo } from "@/lib/proof";

function isActive(pathname: string, href: string) {
  if (href === "/") return pathname === "/";
  return pathname === href || pathname.startsWith(href + "/");
}

export function Nav() {
  const pathname = usePathname() || "/";
  const menuRef = useRef<HTMLDetailsElement>(null);

  useEffect(() => {
    if (menuRef.current) menuRef.current.open = false;
  }, [pathname]);

  useEffect(() => {
    function onPointerDown(e: MouseEvent) {
      const el = menuRef.current;
      if (el?.open && !el.contains(e.target as Node)) el.open = false;
    }
    function onKeyDown(e: KeyboardEvent) {
      const el = menuRef.current;
      if (e.key === "Escape" && el?.open) {
        el.open = false;
        el.querySelector("summary")?.focus();
      }
    }
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, []);

  const navLink = (href: string, label: string, className = "nav-main") => (
    <a
      className={className}
      href={href}
      aria-current={isActive(pathname, href) ? "page" : undefined}
    >
      {label}
    </a>
  );

  return (
    <nav aria-label="Primary">
      <a className="brand" href="/" aria-current={pathname === "/" ? "page" : undefined}>
        <Bug size={20} strokeWidth={2.3} aria-hidden="true" />
        <span>PubBug</span>
      </a>
      {navLink("/lab", "Forensic Lab")}
      {navLink("/challenge", "Challenge")}
      {navLink("/workbench", "Workbench")}
      {navLink("/community", "Community")}
      {navLink("/studio", "Agent Studio", "studio-link")}
      <details className="nav-more" ref={menuRef}>
        <summary>
          <span>Menu</span>
          <ChevronDown size={14} className="nav-chevron" aria-hidden="true" />
        </summary>
        <div className="nav-menu-panel">
          <a className="mobile-only" href="/audit" aria-current={isActive(pathname, "/audit") ? "page" : undefined}>
            Check a paper
          </a>
          <a className="mobile-only" href="/lab" aria-current={isActive(pathname, "/lab") ? "page" : undefined}>
            Forensic Lab
          </a>
          <a className="mobile-only" href="/challenge" aria-current={isActive(pathname, "/challenge") ? "page" : undefined}>
            Challenge
          </a>
          <a href="/checks" aria-current={isActive(pathname, "/checks") ? "page" : undefined}>
            Open checks
          </a>
          <a className="mobile-only" href="/workbench" aria-current={isActive(pathname, "/workbench") ? "page" : undefined}>
            Workbench
          </a>
          <a className="mobile-only" href="/community" aria-current={isActive(pathname, "/community") ? "page" : undefined}>
            Community
          </a>
          <a href="/supplements" aria-current={isActive(pathname, "/supplements") ? "page" : undefined}>
            Supplement &amp; PRNG screener
          </a>
          <a href="/screen" aria-current={isActive(pathname, "/screen") ? "page" : undefined}>
            Bulk screener
          </a>
          <a href="/tools/source-data-checker" aria-current={isActive(pathname, "/tools/source-data-checker") ? "page" : undefined}>
            Source Data checker
          </a>
          <a href="/tools/p-value-checker" aria-current={isActive(pathname, "/tools") && !isActive(pathname, "/tools/source-data-checker") ? "page" : undefined}>
            Calculators
          </a>
          <a href="/extension" aria-current={isActive(pathname, "/extension") ? "page" : undefined}>
            Browser extension
          </a>
          <a href="/agents" aria-current={isActive(pathname, "/agents") ? "page" : undefined}>
            API &amp; Agents
          </a>
          <a href="/me" aria-current={isActive(pathname, "/me") ? "page" : undefined}>
            My work
          </a>
          <hr className="nav-sep" />
          <a href={repo} target="_blank" rel="noreferrer">
            GitHub ↗
          </a>
          <a href="https://bunsen.science/" target="_blank" rel="noreferrer">
            Bunsen ↗
          </a>
        </div>
      </details>
      <a className="nav-main nav-ext" href={repo} target="_blank" rel="noreferrer">
        GitHub ↗
      </a>
      <a
        className="cta nav-cta"
        href="/audit"
        aria-current={isActive(pathname, "/audit") ? "page" : undefined}
      >
        Check a paper
      </a>
    </nav>
  );
}
