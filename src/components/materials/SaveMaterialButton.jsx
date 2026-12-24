"use client";

import { useState } from "react";
import { FaHeart, FaRegHeart } from "react-icons/fa";
import AddToCollectionModal from "@/components/collections/AddToCollectionModal";
import { useWallet } from "@/hooks/useWallet";
import { useSavedMaterials } from "@/hooks/api/useSavedMaterials";

export default function SaveMaterialButton({ material, variant = "card", className = "" }) {
  const [pickerOpen, setPickerOpen] = useState(false);
  const { isConnected, connect, state } = useWallet();
  const { isSaved, toggleSaved, isToggling, pendingMaterialId, toggleError } = useSavedMaterials();
  const materialId = String(material?._id || material?.id || material?.materialId || "");
  const saved = isSaved(materialId);
  const isPending = isToggling && pendingMaterialId === materialId;
  const isWalletBusy = state.status === "connecting" || state.status === "initializing";
  const disabled = isPending || isWalletBusy || !materialId;
  const detail = variant === "detail";
  const Icon = saved ? FaHeart : FaRegHeart;
  const label = !isConnected ? "Connect wallet to save" : saved ? "Unsave material" : "Save material";

  function openPicker(event) {
    event.preventDefault();
    event.stopPropagation();
    if (!isConnected) { connect(); return; }
    setPickerOpen(true);
  }

  function toggleFavorite(event) {
    event.preventDefault();
    event.stopPropagation();
    if (disabled) return;
    if (!isConnected) { connect(); return; }
    toggleSaved(material);
    if (!saved) setPickerOpen(true);
  }

  const position = detail
    ? "px-6 py-2 font-semibold rounded-md flex items-center gap-2"
    : "absolute right-3 top-3 z-20 inline-flex h-9 w-9 items-center justify-center rounded-full shadow-sm";
  const color = saved
    ? "border-rose-200 bg-rose-50 text-rose-600 hover:bg-rose-100"
    : "border-gray-300 bg-white/90 text-gray-600 hover:text-rose-600";

  return <>
    <button
      type="button"
      onClick={toggleFavorite}
      disabled={disabled}
      aria-label={detail ? undefined : label}
      aria-pressed={isConnected ? saved : undefined}
      aria-busy={isPending}
      title={label}
      className={`${position} ${color} border transition disabled:opacity-60 disabled:cursor-not-allowed ${className}`}
    >
      <Icon aria-hidden="true" />
      {detail && (isPending ? "Updating..." : label)}
    </button>
    <button
      type="button"
      onClick={openPicker}
      disabled={isWalletBusy || !materialId}
      aria-label="Add to Collection"
      aria-haspopup="dialog"
      aria-expanded={pickerOpen}
      title="Add to Collection"
      className={detail ? "rounded border px-3 py-2" : "absolute left-3 top-12 z-20 rounded-full border bg-white px-2 py-1 text-xs text-blue-700"}
    >{detail ? "Add to Collection" : "+ List"}</button>
    {toggleError && <span role="alert" className="text-xs text-red-700">Could not update favorite. Try again.</span>}
    {pickerOpen && <AddToCollectionModal material={material} onClose={() => setPickerOpen(false)} />}
  </>;
}
