"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { Permission } from "@/lib/permissions";
import { NEW_MENU, SETTINGS_TABS, activeHref, allowed, firstAllowed, sidebarSections } from "@/lib/nav";

type User = { name: string; roleName: string };

// The app frame: sidebar (a slide-out drawer on phones), top bar with search
// and "+ New", and a bottom bar on phones. Page content is passed in as children.
export function AppShell({ permissions, newCount, user, signOut, children }: {
  permissions: Permission[]; newCount: number; user: User; signOut: ReactNode; children: ReactNode;
}) {
  const path = usePathname();
  const [drawer, setDrawer] = useState(false);
  const [lastPath, setLastPath] = useState(path);
  // Close the drawer when the page changes.
  if (lastPath !== path) { setLastPath(path); setDrawer(false); }

  useEffect(() => {
    if (!drawer) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setDrawer(false); };
    document.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => { document.removeEventListener("keydown", onKey); document.body.style.overflow = ""; };
  }, [drawer]);

  const nav = <SidebarNav permissions={permissions} newCount={newCount} user={user} signOut={signOut} />;
  const canNewLead = allowed(permissions, "enquiries.edit");

  return (
    <div className="min-h-screen lg:flex">
      <aside className="sticky top-0 hidden h-screen w-60 shrink-0 flex-col bg-neutral-950 px-4 py-5 lg:flex">{nav}</aside>

      {drawer && (
        <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true" aria-label="Menu">
          <button type="button" aria-label="Close menu" className="absolute inset-0 bg-black/40" onClick={() => setDrawer(false)} />
          <aside className="absolute inset-y-0 left-0 flex w-72 max-w-[85vw] flex-col bg-neutral-950 px-4 py-5">{nav}</aside>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-14 items-center gap-2 border-b border-neutral-200 bg-white/95 px-3 backdrop-blur lg:gap-3 lg:px-8">
          <button type="button" onClick={() => setDrawer(true)} aria-label="Open menu"
            className="flex h-10 w-10 items-center justify-center rounded-lg text-lg hover:bg-neutral-100 lg:hidden">☰</button>
          <Link href="/" className="flex items-center gap-2 font-bold lg:hidden">
            <span className="flex h-7 w-7 items-center justify-center rounded-md bg-neutral-950 text-sm text-white">✈</span>TravelDesk
          </Link>
          <SearchBox />
          <div className="ml-auto flex items-center gap-2">
            <Link href="/search" aria-label="Search" className="flex h-10 w-10 items-center justify-center rounded-lg text-xl hover:bg-neutral-100 md:hidden">⌕</Link>
            <NewMenu permissions={permissions} />
          </div>
        </header>
        <main className="min-w-0 flex-1 px-4 pb-24 pt-5 lg:px-8 lg:pb-8 lg:pt-6">{children}</main>
      </div>

      <nav aria-label="Quick" className="fixed inset-x-0 bottom-0 z-30 flex h-16 items-center justify-around border-t border-neutral-200 bg-white pb-[env(safe-area-inset-bottom)] lg:hidden">
        <BottomLink href="/" label="My day" icon="◎" on={path === "/"} />
        {allowed(permissions, "enquiries.view") && <BottomLink href="/enquiries" label="Leads" icon="✉" on={path.startsWith("/enquiries") && path !== "/enquiries/new"} count={newCount} />}
        {canNewLead && (
          <Link href="/enquiries/new" aria-label="New lead" className="flex h-12 w-12 items-center justify-center rounded-2xl bg-neutral-950 text-2xl text-white">+</Link>
        )}
        {allowed(permissions, "bookings.view") && <BottomLink href="/bookings" label="Trips" icon="▤" on={path.startsWith("/bookings")} />}
        <button type="button" onClick={() => setDrawer(true)} className="flex w-16 flex-col items-center gap-0.5 text-[11px] text-neutral-500">
          <span className="text-base">☰</span>More
        </button>
      </nav>
    </div>
  );
}

function BottomLink({ href, label, icon, on, count }: { href: string; label: string; icon: string; on: boolean; count?: number }) {
  return (
    <Link href={href} aria-current={on ? "page" : undefined}
      className={`relative flex w-16 flex-col items-center gap-0.5 text-[11px] ${on ? "font-semibold text-neutral-950" : "text-neutral-500"}`}>
      <span className="text-base">{icon}</span>{label}
      {!!count && <span className="absolute -top-1 right-2 rounded-full bg-neutral-950 px-1.5 text-[10px] font-bold text-white">{count}</span>}
    </Link>
  );
}

function SidebarNav({ permissions, newCount, user, signOut }: { permissions: Permission[]; newCount: number; user: User; signOut: ReactNode }) {
  const path = usePathname();
  const current = activeHref(path, permissions);
  const settings = firstAllowed(permissions, SETTINGS_TABS);
  return (
    <>
      <Link href="/" className="mb-6 flex items-center gap-3 px-2 text-xl font-bold text-white">
        <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-white text-neutral-950">✈</span>
        TravelDesk
      </Link>
      <nav className="sidebar-scroll -mr-2 flex-1 overflow-y-auto pr-2" aria-label="Main">
        {sidebarSections(permissions).map((s, i) => (
          <div key={s.title ?? i} className={i ? "mt-4" : ""}>
            {s.title && <p className="mb-1 px-3 text-[11px] font-semibold text-neutral-500">{s.title}</p>}
            {s.items.map((it) => {
              const on = current === it.href;
              return (
                <Link key={it.href + it.label} href={it.href} aria-current={on ? "page" : undefined}
                  className={`mb-0.5 flex items-center gap-3 rounded-lg px-3 py-2 text-sm ${on ? "bg-white font-semibold text-neutral-950" : "text-neutral-400 hover:bg-neutral-900 hover:text-white"}`}>
                  <span className="w-4 text-center" aria-hidden>{it.icon}</span>
                  {it.label}
                  {it.href === "/enquiries" && newCount > 0 && (
                    <span className={`ml-auto rounded-full px-2 text-[11px] font-bold ${on ? "bg-neutral-950 text-white" : "bg-white text-neutral-950"}`} title={`${newCount} new leads`}>{newCount}</span>
                  )}
                </Link>
              );
            })}
          </div>
        ))}
      </nav>
      {settings && (
        <Link href={settings.href} aria-current={current === "#settings" ? "page" : undefined}
          className={`mt-3 flex items-center gap-3 rounded-lg px-3 py-2 text-sm ${current === "#settings" ? "bg-white font-semibold text-neutral-950" : "text-neutral-400 hover:bg-neutral-900 hover:text-white"}`}>
          <span className="w-4 text-center" aria-hidden>⚙</span>Settings
        </Link>
      )}
      <div className="mt-2 flex items-center gap-3 rounded-xl bg-neutral-900 p-3 text-sm">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white font-bold text-neutral-950">{user.name.charAt(0).toUpperCase()}</span>
        <div className="min-w-0 flex-1">
          <p className="truncate font-semibold text-white">{user.name}</p>
          <p className="truncate text-xs text-neutral-400">{user.roleName}</p>
        </div>
        {signOut}
      </div>
    </>
  );
}

// Search from any page. Ctrl+K or "/" jumps to it.
function SearchBox() {
  const ref = useRef<HTMLInputElement>(null);
  const router = useRouter();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = e.target instanceof HTMLElement && e.target.closest("input, textarea, select, [contenteditable]");
      if ((e.key === "k" && (e.ctrlKey || e.metaKey)) || (e.key === "/" && !typing)) {
        e.preventDefault();
        if (ref.current && ref.current.offsetParent) ref.current.focus(); else router.push("/search");
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [router]);
  return (
    <form action="/search" role="search" className="relative hidden max-w-lg flex-1 md:block">
      <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-neutral-400" aria-hidden>⌕</span>
      <input ref={ref} name="q" type="search" aria-label="Search everything" autoComplete="off"
        placeholder="Search customers, phone, trip #, invoice, passport…"
        className="h-10 w-full rounded-lg border border-neutral-200 bg-neutral-50 pl-9 pr-16 text-sm outline-none focus:border-neutral-950 focus:bg-white focus:ring-1 focus:ring-neutral-950" />
      <kbd className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 rounded border border-neutral-300 px-1.5 text-[10px] text-neutral-500">Ctrl K</kbd>
    </form>
  );
}

function NewMenu({ permissions }: { permissions: Permission[] }) {
  const items = NEW_MENU.filter((i) => allowed(permissions, i.perm));
  const ref = useRef<HTMLDetailsElement>(null);
  const path = usePathname();
  useEffect(() => { ref.current?.removeAttribute("open"); }, [path]);
  useEffect(() => {
    const close = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) ref.current.removeAttribute("open"); };
    document.addEventListener("click", close);
    return () => document.removeEventListener("click", close);
  }, []);
  if (!items.length) return null;
  return (
    <details ref={ref} className="relative">
      <summary className="btn cursor-pointer list-none [&::-webkit-details-marker]:hidden">+ New <span className="text-[10px]" aria-hidden>▾</span></summary>
      <div className="absolute right-0 z-40 mt-2 w-56 rounded-xl border border-neutral-200 bg-white p-1.5 shadow-lg">
        {items.map((i) => (
          <Link key={i.href + i.label} href={i.href} onClick={() => ref.current?.removeAttribute("open")}
            className="flex items-center gap-3 rounded-lg px-3 py-2 text-sm hover:bg-neutral-100">
            <span className="w-4 text-center text-neutral-500" aria-hidden>{i.icon}</span>{i.label}
          </Link>
        ))}
      </div>
    </details>
  );
}
