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
      {navLink("/#findings", "Findings")}
      {navLink("/checks", "Open checks")}
      {navLink("/tools", "Tools")}
      {navLink("/lab", "Forensic Lab")}
      {navLink("/community", "Community")}
      {navLink("/studio", "Agent Studio", "studio-link")}
      <details className="nav-more" ref={menuRef}>
        <summary>
          <span>Menu</span>
          <ChevronDown size={14} className="nav-chevron" aria-hidden="true" />
        </summary>
        <div className="nav-menu-panel" onClick={e => { if ((e.target as Element).closest("a") && menuRef.current) menuRef.current.open = false; }}>
          <div className="nav-section">
            <strong>Check evidence</strong>
            {navLink("/notebook", "Review a manuscript", "")}
            {navLink("/start", "Guided audit", "")}
            {navLink("/audit", "Check a paper", "")}
            {navLink("/tools", "All tools", "mobile-only")}
            {navLink("/lab", "Forensic Lab", "mobile-only")}
            {navLink("/workbench", "Audit workbench", "")}
            {navLink("/tools#calculators", "Calculators", "")}
            {navLink("/screen", "Reference screener", "")}
            {navLink("/supplements", "Spreadsheet screener", "")}
            {navLink("/tools/source-data-checker", "Source data checker", "")}
          </div>
          <div className="nav-section">
            <strong>Participate</strong>
            {navLink("/weekly", "Weekly puzzle", "")}
            {navLink("/join", "Founding contributors", "")}
            {navLink("/#findings", "Findings", "mobile-only")}
            {navLink("/checks", "Open checks", "mobile-only")}
            {navLink("/community", "Community", "mobile-only")}
            {navLink("/challenge", "100-check challenge", "")}
            {navLink("/contribute", "Report a finding", "")}
            {navLink("/review", "Review submissions", "")}
            {navLink("/journal-club", "Journal club", "")}
            {navLink("/me", "My work", "")}
          </div>
          <div className="nav-section nav-project">
          <strong>Project</strong>
          {navLink("/extension", "Browser extension", "")}
          {navLink("/agents", "API & agents", "")}
          <a href={repo} target="_blank" rel="noreferrer">
            GitHub ↗
          </a>
          <a href="https://bunsen.science/" target="_blank" rel="noreferrer">
            Bunsen ↗
          </a>
          </div>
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
