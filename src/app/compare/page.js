"use client";

import Link from "next/link";
import Navbar from "@/components/Navbar";
import { useComparison } from "@/hooks/useComparison";

export default function ComparePage() {
  const { comparedItems, openComparisonModal } = useComparison();

  return (
    <>
      <Navbar />

      <main id="main" tabIndex={-1} className="min-h-screen bg-[#fffaf6] px-4 py-8 focus:outline-none md:px-8">
        <div className="max-w-7xl mx-auto">
          <div className="mb-6">
            <h1 className="text-2xl font-bold text-gray-900">
              Course Comparison
            </h1>
            <p className="text-sm text-gray-600 mt-1">
              Compare up to four learning materials side by side. Your selection is saved on this device.
            </p>
          </div>

          {comparedItems.length > 0 ? (
            <section className="rounded-xl border border-gray-200 bg-white p-6">
              <p className="text-sm text-gray-700" role="status">
                {comparedItems.length} {comparedItems.length === 1 ? "material" : "materials"} selected.
              </p>
              <button
                type="button"
                onClick={openComparisonModal}
                className="mt-4 rounded-lg bg-blue-700 px-4 py-2 font-semibold text-white hover:bg-blue-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700"
              >
                Open comparison
              </button>
            </section>
          ) : (
            <section className="rounded-xl border border-gray-200 bg-white p-6">
              <p className="text-sm text-gray-700">No materials selected yet.</p>
              <Link
                href="/marketplace"
                className="mt-4 inline-flex rounded-lg bg-blue-700 px-4 py-2 font-semibold text-white hover:bg-blue-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700"
              >
                Browse materials
              </Link>
            </section>
          )}
        </div>
      </main>
    </>
  );
}
