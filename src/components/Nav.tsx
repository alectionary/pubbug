"use client";
import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";
import { ChevronDown } from "lucide-react";
import { BrandMark } from "@/components/BrandMark";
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
    const isDesktop =
      /PubBugDesktop/i.test(navigator.userAgent) ||
      new URLSearchParams(window.location.search).get("desktop") === "1";
    if (isDesktop) {
      document.documentElement.dataset.desktop = "true";
    }
  }, []);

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
        <BrandMark size={22} />
        <span>PubBug</span>
      </a>
      {navLink("/checks", "Open bugs")}
      {navLink("/lab", "Forensic Lab")}
      {navLink("/tools", "Tools")}
      {navLink("/ideas", "Ideas")}
      {navLink("/agents", "Agents & MCP")}
      <details className="nav-more" ref={menuRef}>
        <summary>
          <span>Menu</span>
          <ChevronDown size={14} className="nav-chevron" aria-hidden="true" />
        </summary>
        <div className="nav-menu-panel">
          <div className="nav-section">
            <strong>Check a paper</strong>
            {navLink("/validate", "Super Paper Validator", "")}
            {navLink("/validate?mode=collaborator", "Check a collaborator", "")}
            {navLink("/validate?mode=draft", "Check your own draft (private)", "")}
            {navLink("/studio?mode=presubmit", "Pre-submission self-check", "")}
            {navLink("/studio?mode=peer-review", "Peer review co-pilot", "")}
            {navLink("/notebook", "Private manuscript check", "")}
            {navLink("/lab", "Forensic Lab", "mobile-only")}
            {navLink("/tools", "All tools", "mobile-only")}
            {navLink("/audit", "Quick paper scan", "")}
            {navLink("/screen", "Reference & BibTeX screener", "")}
            {navLink("/tools/source-data-checker", "Source data checker", "")}
            {navLink("/tools#calculators", "Statistical calculators", "")}
          </div>
          <div className="nav-section">
            <strong>Public bug tracker</strong>
            {navLink("/#findings", "All open bugs", "")}
            {navLink("/checks", "Open bugs", "mobile-only")}
            {navLink("/community", "Community", "")}
            {navLink("/ideas", "Ideas & roadmap", "mobile-only")}
            {navLink("/contribute", "Report a bug", "")}
            {navLink("/review", "Review submissions", "")}
            {navLink("/journal-club", "Journal club", "")}
            {navLink("/me", "My work", "")}
          </div>
          <div className="nav-section nav-project">
            <strong>Desktop, MCP &amp; project</strong>
            {navLink("/agents", "Connect AI agents (MCP)", "mobile-only")}
            {navLink("/compute", "Donate Colab compute", "")}
            {navLink("/companion", "Desktop companion app", "")}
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
