"use client";

import Link from "next/link";
import BottomSheet from "./BottomSheet";

export default function MobileDrawer({ isOpen, onClose, address, networkName, balance, onDisconnect, walletButton }) {
  return <BottomSheet isOpen={isOpen} onClose={onClose} title="Navigation" mobileDrawer>
    <div className="mb-5 rounded-xl bg-slate-100 p-4 dark:bg-slate-800">
      <p className="font-semibold">{address ? "Your account" : "Welcome to ScholarMarket"}</p>
      {address ? <><p className="mt-2 break-all text-sm">{address}</p><p className="mt-2 text-sm">{networkName}{balance ? ` · ${Number(balance).toFixed(2)} XLM` : ""}</p></> : walletButton}
    </div>
    <nav aria-label="Mobile menu" className="flex flex-col">
      {[["/", "Home"], ["/marketplace", "Explore materials"], ["/collections", "Saved collections"], ["/dashboard/purchases", "My Learning"], ["/dashboard", "Dashboard"], ["/dashboard/settings", "Profile & settings"]].map(([href, label]) => <Link key={href} href={href} onClick={onClose} className="flex min-h-12 items-center rounded-xl px-3 hover:bg-blue-50 dark:hover:bg-slate-800">{label}</Link>)}
    </nav>
    {address && <button type="button" onClick={() => { onClose(); onDisconnect(); }} className="mt-4 min-h-12 w-full rounded-xl bg-red-50 px-4 text-red-700">Disconnect wallet</button>}
  </BottomSheet>;
}
