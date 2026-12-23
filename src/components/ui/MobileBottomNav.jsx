"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { FiHome, FiCompass, FiHeart, FiBookOpen, FiUser } from "react-icons/fi";

const items = [["/", "Home", FiHome], ["/marketplace", "Explore", FiCompass], ["/collections", "Saved", FiHeart], ["/dashboard/purchases", "My Learning", FiBookOpen], ["/dashboard/settings", "Profile", FiUser]];
export default function MobileBottomNav() {
  const pathname = usePathname();
  return <nav aria-label="Mobile quick navigation" className="mobile-bottom-nav fixed inset-x-0 bottom-0 z-[110] grid grid-cols-5 border-t border-gray-200 bg-white/95 px-1 backdrop-blur sm:hidden dark:border-slate-700 dark:bg-slate-900/95">
    {items.map(([href, label, Icon]) => {
      const active = href === "/" ? pathname === href : pathname?.startsWith(href);
      return <Link key={href} href={href} aria-current={active ? "page" : undefined} className={`flex min-h-14 min-w-0 flex-col items-center justify-center gap-1 rounded-lg px-1 text-[10px] focus-visible:ring-2 focus-visible:ring-blue-600 ${active ? "font-bold text-blue-700 dark:text-blue-300" : "text-gray-600 dark:text-gray-300"}`}><Icon aria-hidden="true" className="h-5 w-5" /><span className="text-center">{label}</span></Link>;
    })}
  </nav>;
}
