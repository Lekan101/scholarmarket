"use client";

import Link from "next/link";
import { FaShoppingCart, FaStar } from "react-icons/fa";
import SaveMaterialButton from "./SaveMaterialButton";
import HighlightedText from "@/components/HighlightedText";

export default function MaterialListRow({
  material,
  searchQuery = "",
  isAlreadyInCart = false,
  onAddToCart,
}) {
  const materialId = material._id || material.id;
  const creatorAddress = material.userAddress || material.ownerAddress || "default";
  const avgRating = material.averageScore ?? material.rating ?? 0;
  const feedbackCount = material.feedbackCount ?? 0;

  return (
    <article
      role="listitem"
      className="w-full min-w-0 bg-white border border-gray-200 rounded-xl p-3 sm:p-4 shadow-sm hover:shadow-md hover:border-blue-300 transition-all flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3"
    >
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          {material.subject && (
            <span className="inline-block bg-gray-100 text-gray-700 font-semibold text-[11px] px-2 py-0.5 rounded-md border border-gray-200">
              {material.subject}
            </span>
          )}
          <span className="inline-flex items-center gap-1 text-xs font-semibold text-gray-700">
            <FaStar className="text-yellow-400 w-3.5 h-3.5 shrink-0" />
            {avgRating}
            <span className="text-[11px] text-gray-400 font-normal">({feedbackCount})</span>
          </span>
        </div>

        <Link href={`/marketplace/${materialId}`} className="block min-w-0">
          <h3 className="text-sm sm:text-base font-bold text-gray-900 truncate hover:text-blue-600 transition-colors">
            <HighlightedText text={material.title} query={searchQuery} />
          </h3>
        </Link>

        <p className="text-xs text-gray-500 truncate">
          by{" "}
          <Link href={`/creator/${creatorAddress}`} className="font-semibold text-blue-600 hover:underline">
            {material.author || "Anonymous"}
          </Link>
        </p>
      </div>

      <div className="flex flex-wrap items-center justify-between sm:justify-end gap-2 shrink-0">
        <div className="bg-blue-50 text-blue-700 px-2.5 py-1 rounded-lg text-sm font-bold border border-blue-100">
          {material.price}
          <span className="text-[10px] font-medium text-blue-500 ml-1">XLM</span>
        </div>

        <SaveMaterialButton material={material} />

        <button
          type="button"
          onClick={() => onAddToCart?.(material)}
          className={`flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg font-bold text-xs border transition-all focus-visible:ring-2 focus-visible:ring-blue-500 ${
            isAlreadyInCart
              ? "bg-emerald-600 border-emerald-700 text-white"
              : "bg-blue-600 hover:bg-blue-700 border-blue-700 text-white"
          }`}
        >
          <FaShoppingCart className="w-3 h-3" />
          {isAlreadyInCart ? "In Cart" : "Add to Cart"}
        </button>
      </div>
    </article>
  );
}
