"use client";
import { Suspense, useEffect, useRef, useState } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { ArrowUpRight, BookOpen, Bot, ChevronDown, FileCheck2, Users } from "lucide-react";
import { BrandMark } from "@/components/BrandMark";
import { followingKey, readFollowingUnread } from "@/components/Following";
import { NAV_MENU_GROUPS, WORKBENCH_TOOLS, type NavGroupItem, type SurfacePillar } from "@/lib/domain/surface-architecture";
import { repo } from "@/lib/constants";

const icons = { ledger: BookOpen, workbench: FileCheck2, community: Users, infrastructure: Bot };
const shortcuts: Record<SurfacePillar, string[]> = {
  ledger: ["/assessments", "/library", "/citations", "/me", "/methodology"],
  workbench: ["/author-review", "/validate?mode=text", "/notebook", "/tools", "/screen"],
  community: ["/discussions", "/contributors", "/checks", "/second-reading", "/community", "/map"],
  infrastructure: ["/studio", "/lab", "/agents"],
};
const primary = [["/", "Find a paper"], ["/discussions", "Discussions"], ["/cases", "Findings"], ["/scans", "Scans"], ["/tools", "Tools"], ["/?following=1", "Following"]] as const;

type MenuProps = { tools: NavGroupItem[] };

const mainLinks = NAV_MENU_GROUPS.flatMap(group => group.items);
const fileLinks = WORKBENCH_TOOLS.filter(tool => !mainLinks.some(link => link.href === tool.href))
  .map(tool => ({ href: tool.href, label: tool.title, hint: tool.inputs }));
const searchText = (term: string) => term.toLowerCase().replace(/[-–—]/g, " ").replace(/×/g, "x");

export function Nav({ tools }: MenuProps) {
  return <Suspense fallback={<Navigation search="" tools={tools} />}><CurrentNavigation tools={tools} /></Suspense>;
}

function CurrentNavigation({ tools }: MenuProps) {
  const search = useSearchParams();
  const pathname = usePathname();
  return <Navigation tools={tools} key={pathname + "?" + search.toString()} search={search.toString()} />;
}

function Navigation({search, tools}: MenuProps & {search: string}) {
  const pathname = usePathname() || "/";
  const menuRef = useRef<HTMLDetailsElement>(null);
  const query = new URLSearchParams(search);
  const following = pathname === "/" && query.get("following") === "1";
  function isActive(href: string) {
    if (href === "/?following=1") return following;
    if (href === "/") return !following && (pathname === "/" || pathname.startsWith("/paper/"));
    if (href === "/validate") return pathname === "/validate" && !query.get("mode");
    const [path, params] = href.split("?");
    if (!path || !(pathname === path || pathname.startsWith(path + "/"))) return false;
    return Array.from(new URLSearchParams(params)).every(([key, value]) => query.get(key) === value);
  }
  const currentGroup = NAV_MENU_GROUPS.find(group => shortcuts[group.pillar].some(isActive));
  const [expanded, setExpanded] = useState<SurfacePillar | null>(currentGroup?.pillar ?? "workbench");
  const [filter, setFilter] = useState("");
  const terms = searchText(filter.trim()).split(/\s+/).filter(Boolean);
  const links = terms.length ? [...mainLinks, ...tools, ...fileLinks].filter(item => {
    const inputs = WORKBENCH_TOOLS.find(tool => tool.href === item.href)?.inputs;
    const text = searchText([item.label, item.hint, item.href, inputs].join(" "));
    return terms.every(term => text.includes(term));
  }) : mainLinks;
  const [followingUnread, setFollowingUnread] = useState(0);

  useEffect(() => {
    const syncUnread = () => setFollowingUnread(readFollowingUnread());
    syncUnread();
    window.addEventListener(followingKey, syncUnread);
    window.addEventListener("storage", syncUnread);
    return () => {
      window.removeEventListener(followingKey, syncUnread);
      window.removeEventListener("storage", syncUnread);
    };
  }, []);

  useEffect(() => {
    if (/PubBugDesktop/i.test(navigator.userAgent) || new URLSearchParams(window.location.search).get("desktop") === "1") {
      document.documentElement.dataset.desktop = "true";
    }
    function onOutside(e: Event) {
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
    document.addEventListener("pointerdown", onOutside);
    document.addEventListener("focusin", onOutside);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onOutside);
      document.removeEventListener("focusin", onOutside);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, []);

  function closeMenu() {
    if (menuRef.current) menuRef.current.open = false;
  }

  const navLink = (href: string, label: string, className = "nav-main") => (
    <a key={href} className={className} href={href} aria-current={isActive(href) ? "page" : undefined} onClick={closeMenu}>
      {label}
      {href === "/?following=1" && followingUnread > 0 && (
        <>
          <span
            className="nav-count"
            aria-hidden="true"
            style={{
              marginLeft: "4px",
              fontSize: "0.78em",
              fontWeight: 500,
              color: "var(--dim)",
              fontVariantNumeric: "tabular-nums",
            }}
          >
            ({followingUnread})
          </span>
          <span className="sr-only"> ({followingUnread} unread)</span>
        </>
      )}
    </a>
  );

  return (
    <nav aria-label="Primary">
      <a className="brand" href="/">
        <BrandMark size={22} />
        <span>PubBug</span>
      </a>
      {primary.map(([href,label]) => navLink(href,label))}
      <details className="nav-more" ref={menuRef} onToggle={event => { if (!event.currentTarget.open) setFilter(""); }}>
        <summary>
          <span>Menu</span>
          <ChevronDown size={14} className="nav-chevron" aria-hidden="true" />
        </summary>
        <div className="nav-menu-panel">
          {!terms.length && <div className="nav-shortcuts">{primary.map(([href,label]) => navLink(href,label))}</div>}
          <div className="nav-finder">
            <input type="search" aria-label="Filter menu links" placeholder="Filter tools and pages" value={filter}
              onChange={event => setFilter(event.target.value)} />
            {terms.length > 0 && <div>
              <span role="status">{links.length ? links.length + (links.length === 1 ? " link" : " links") : "No matching links. Try PDF or references."}</span>
              {links.map(item => <a key={item.href} href={item.href} className="nav-menu-item" onClick={closeMenu}>
                <span className="nav-item-label">{item.label}</span>
                <span className="nav-item-hint">{item.hint}</span>
              </a>)}
            </div>}
          </div>
          {!terms.length && NAV_MENU_GROUPS.map(({title,pillar}) => {
            const Icon = icons[pillar];
            const active = expanded === pillar;
            const visible = shortcuts[pillar].flatMap(href => links.filter(item => item.href === href));
            const label = <><Icon size={17} strokeWidth={1.8} aria-hidden="true"/>{title}</>;
            return <div key={pillar} className="nav-section">
              <strong>{label}</strong>
              <button type="button" aria-expanded={active} aria-controls={"nav-"+pillar}
                onClick={() => setExpanded(active ? null : pillar)}>
                {label}<ChevronDown size={16} aria-hidden="true" />
              </button>
              <div id={"nav-"+pillar}>
                {visible.map((item, index) => (
                  <a key={item.href} href={item.href} className="nav-menu-item"
                    aria-label={item.label} aria-describedby={"hint-"+pillar+"-"+index}
                    aria-current={isActive(item.href) ? "page" : undefined} onClick={closeMenu}>
                    <span className="nav-item-label">{item.label}</span>
                    <span className="nav-item-hint" id={"hint-"+pillar+"-"+index}>{item.hint}</span>
                  </a>
                ))}
              </div>
            </div>;
          })}
          <div className="nav-menu-footer">
            <a href="/directory" onClick={closeMenu} style={{ marginRight: "auto", color: "var(--ink)", fontWeight: 550 }}>
              All pages and tools →
            </a>
            <a href={repo} target="_blank" rel="noreferrer" onClick={closeMenu}>
              GitHub <ArrowUpRight size={14} aria-hidden="true" />
            </a>
            <a href="https://bunsen.science/" target="_blank" rel="noreferrer" onClick={closeMenu}>
              Bunsen <ArrowUpRight size={14} aria-hidden="true" />
            </a>
          </div>
        </div>
      </details>
      {navLink("/validate", "Check a paper", "cta studio-link")}
    </nav>
  );
}
