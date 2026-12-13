"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ShieldAlert, Terminal, FlaskConical, GitPullRequest } from "lucide-react";

const NAV_ITEMS = [
  { href: "/", label: "Registry", icon: ShieldAlert },
  { href: "/audit", label: "Audit a Paper", icon: FlaskConical },
  { href: "/contribute", label: "Contribute & CLI", icon: GitPullRequest },
];

export function Navbar() {
  const pathname = usePathname();

  return (
    <header className="sticky top-0 z-40 border-b border-[#e4e2dc] bg-[#f8f7f4]/90 backdrop-blur-md">
      <div className="mx-auto flex h-14 max-w-6xl items-center justify-between px-4 sm:px-6">
        <Link href="/" className="flex items-center gap-2.5 group">
          <span className="flex h-7 w-7 items-center justify-center rounded bg-[#111110] text-[#f8f7f4] font-mono-code text-xs font-bold tracking-tight transition-transform group-hover:scale-105">
            CV
          </span>
          <div className="flex items-baseline gap-2">
            <span className="font-mono-code text-sm font-bold tracking-tight text-[#111110]">
              PaperCVE
            </span>
            <span className="hidden rounded border border-[#e4e2dc] bg-[#f1efe9] px-1.5 py-0.5 font-mono-code text-[10px] uppercase tracking-wider text-[#57534e] sm:inline">
              open registry
            </span>
          </div>
        </Link>

        <nav className="flex items-center gap-1 sm:gap-2">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active =
              item.href === "/" ? pathname === "/" : pathname.startsWith(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors sm:px-3 sm:text-sm ${
                  active
                    ? "bg-[#111110] text-[#f8f7f4]"
                    : "text-[#57534e] hover:bg-[#eceae3] hover:text-[#111110]"
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{item.label}</span>
              </Link>
            );
          })}

          <a
            href="https://github.com/dnncha/papercve"
            target="_blank"
            rel="noreferrer"
            className="ml-1 hidden items-center gap-1.5 rounded-md border border-[#d6d3cd] bg-white px-2.5 py-1.5 font-mono-code text-xs font-medium text-[#111110] transition-colors hover:border-[#111110] sm:flex"
          >
            <Terminal className="h-3.5 w-3.5" />
            <span>GitHub</span>
          </a>
        </nav>
      </div>
    </header>
  );
}
