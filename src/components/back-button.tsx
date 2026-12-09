"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, type MouseEvent } from "react";

// Counts page changes inside the app (soft navigations). When we have moved at
// least once inside the app, "Back" goes to the previous page exactly as it was
// (same filters, sort and page). Otherwise (opened from a link, new tab,
// refresh) it goes to the fallback list page.
let inAppSteps = 0;
let lastPath: string | null = null;

export function NavTracker() {
  const path = usePathname();
  useEffect(() => {
    if (lastPath !== null && lastPath !== path) inAppSteps++;
    lastPath = path;
  }, [path]);
  return null;
}

export function BackButton({ href, label }: { href: string; label: string }) {
  const router = useRouter();
  const onClick = (e: MouseEvent<HTMLAnchorElement>) => {
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return; // new tab etc.
    if (inAppSteps > 0) {
      e.preventDefault();
      router.back();
    }
  };
  return (
    <Link href={href} onClick={onClick}
      className="mb-3 inline-flex items-center gap-1.5 rounded-lg border border-neutral-300 bg-white px-3 py-1.5 text-sm font-medium text-neutral-900 hover:bg-neutral-100">
      <span aria-hidden>←</span> Back<span className="sr-only"> to {label}</span><span className="text-neutral-400" aria-hidden>· {label}</span>
    </Link>
  );
}
