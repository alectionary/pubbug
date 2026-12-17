"use client";
import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";
import { ChevronDown, ArrowUpRight } from "lucide-react";
import { BrandMark } from "@/components/BrandMark";
import { NAV_MENU_GROUPS } from "@/lib/domain/surface-architecture";
import { repo } from "@/lib/proof";

function isActive(pathname: string, href: string) {
  const clean = href.split("?")[0]?.split("#")[0] || "/";
  if (clean === "/") return pathname === "/" || pathname.startsWith("/paper/");
  return pathname === clean || pathname.startsWith(clean + "/");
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
      {navLink("/", "Papers")}
      {navLink("/cases", "Cases")}
      {navLink("/checks", "Review a case")}
      {navLink("/tools", "Tools")}
      {navLink("/me", "My papers")}
      <details className="nav-more" ref={menuRef}>
        <summary>
          <span>Menu</span>
          <ChevronDown size={14} className="nav-chevron" aria-hidden="true" />
        </summary>
        <div className="nav-menu-panel nav-menu-grid">
          {NAV_MENU_GROUPS.map((group) => (
            <div key={group.title} className="nav-section">
              <strong>{group.title}</strong>
              {group.items.map((item) => (
                <a
                  key={item.href}
                  href={item.href}
                  aria-label={item.label}
                  className={item.mobileOnly ? "nav-menu-item mobile-only" : "nav-menu-item"}
                  aria-current={isActive(pathname, item.href) ? "page" : undefined}
                  onClick={closeMenu}
                >
                  <span className="nav-item-label">{item.label}</span>
                  <span className="nav-item-hint">{item.hint}</span>
                </a>
              ))}
            </div>
          ))}
          <div className="nav-menu-footer">
            <a href={repo} target="_blank" rel="noreferrer" onClick={closeMenu}>
              GitHub <ArrowUpRight size={13} aria-hidden="true" />
            </a>
            <a href="https://bunsen.science/" target="_blank" rel="noreferrer" onClick={closeMenu}>
              Bunsen <ArrowUpRight size={13} aria-hidden="true" />
            </a>
          </div>
        </div>
      </details>
      {navLink("/validate", "Check a paper", "cta studio-link")}
    </nav>
  );
}
