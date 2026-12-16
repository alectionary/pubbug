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
    if (pathname && menuRef.current) menuRef.current.open = false;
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

  const closeMenu = () => {
    if (menuRef.current) menuRef.current.open = false;
  };

  const navLink = (href: string, label: string, className = "nav-main") => (
    <a
      className={className}
      href={href}
      aria-current={isActive(pathname, href) ? "page" : undefined}
      onClick={closeMenu}
    >
      {label}
    </a>
  );

  return (
    <nav aria-label="Primary">
      <a className="brand" href="/" aria-current={pathname === "/" ? "page" : undefined}>
        <Bug size={18} strokeWidth={2.2} aria-hidden="true" />
        <span>PubBug</span>
      </a>
      {navLink("/#findings", "Findings")}
      {navLink("/checks", "Open checks")}
      {navLink("/lab", "Forensic Lab")}
      {navLink("/tools", "Tools")}
      {navLink("/community", "Community")}
      <details className="nav-more" ref={menuRef}>
        <summary>
          <span>Menu</span>
          <ChevronDown size={14} className="nav-chevron" aria-hidden="true" />
        </summary>
        <div className="nav-menu-panel">
          <div className="nav-section">
            <strong>Check evidence</strong>
            {navLink("/lab", "Forensic Lab", "mobile-only")}
            {navLink("/tools", "All tools", "mobile-only")}
            {navLink("/audit", "Quick paper scan", "")}
            {navLink("/screen", "Reference screener", "")}
            {navLink("/notebook", "Check my manuscript privately", "")}
            {navLink("/tools/source-data-checker", "Source data checker", "")}
            {navLink("/tools#calculators", "Statistical calculators", "")}
          </div>
          <div className="nav-section">
            <strong>Participate</strong>
            {navLink("/#findings", "Findings", "mobile-only")}
            {navLink("/checks", "Open checks", "mobile-only")}
            {navLink("/community", "Community", "mobile-only")}
            {navLink("/contribute", "Report a finding", "")}
            {navLink("/review", "Review submissions", "")}
            {navLink("/journal-club", "Journal club", "")}
            {navLink("/me", "My work", "")}
          </div>
          <div className="nav-section nav-project">
            <strong>Agents &amp; project</strong>
            {navLink("/agents", "Connect AI agents (MCP)", "")}
            {navLink("/extension", "Browser extension", "")}
            <a href={repo} target="_blank" rel="noreferrer" onClick={closeMenu}>
              GitHub ↗
            </a>
            <a href="https://bunsen.science/" target="_blank" rel="noreferrer" onClick={closeMenu}>
              Bunsen ↗
            </a>
          </div>
        </div>
      </details>
      {navLink("/studio", "Audit Studio", "cta studio-link")}
    </nav>
  );
}
