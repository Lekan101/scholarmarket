"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { FaBookOpen, FaTrash, FaDownload } from "react-icons/fa";
import { useWallet } from "@/hooks/useWallet";
import { WalletStatus } from "@/providers/WalletProvider";
import {
  getOfflineMaterial,
  listOfflineMaterials,
  removeOfflineMaterial,
} from "@/lib/offline/library";

function isPdf(material) {
  return material.contentType === "application/pdf" || /\.pdf$/i.test(material.fileName);
}

export default function OfflineLibraryPage() {
  const { address, state: walletState } = useWallet();
  const [materials, setMaterials] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [openedMaterial, setOpenedMaterial] = useState(null);
  const [openedUrl, setOpenedUrl] = useState(null);

  const refreshLibrary = useCallback(async (walletAddress) => {
    setLoading(true);
    setError(null);
    try {
      setMaterials(await listOfflineMaterials(walletAddress));
    } catch (loadError) {
      setError(loadError.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (walletState.status === WalletStatus.Initializing) return;
    if (!address) {
      setMaterials([]);
      setError("Reconnect the wallet used to save these materials to access this device's offline library.");
      setLoading(false);
      return;
    }
    refreshLibrary(address);
  }, [address, refreshLibrary, walletState.status]);

  useEffect(() => {
    return () => {
      if (openedUrl) URL.revokeObjectURL(openedUrl);
    };
  }, [openedUrl]);

  const openMaterial = async (id) => {
    setError(null);
    try {
      const material = await getOfflineMaterial(address, id);
      if (!material) throw new Error("This material is no longer saved offline.");
      const url = URL.createObjectURL(material.blob);
      setOpenedMaterial(material);
      setOpenedUrl(url);
    } catch (openError) {
      setError(openError.message);
    }
  };

  const deleteMaterial = async (id) => {
    setError(null);
    try {
      await removeOfflineMaterial(address, id);
      if (openedMaterial?.materialId === id) {
        setOpenedMaterial(null);
        setOpenedUrl(null);
      }
      await refreshLibrary(address);
    } catch (deleteError) {
      setError(deleteError.message);
    }
  };

  return (
    <section className="space-y-6">
      <header>
        <h1 className="text-2xl font-bold text-gray-950">My Offline Library</h1>
        <p className="mt-1 text-sm text-gray-700">
          Materials saved on this device are available without an internet connection.
        </p>
        <Link
          href="/dashboard/purchases"
          className="mt-3 inline-flex min-h-10 items-center text-sm font-semibold text-blue-800 underline underline-offset-2"
        >
          Return to purchases
        </Link>
      </header>

      {error && (
        <p role="alert" className="rounded-lg border border-red-300 bg-red-50 p-3 text-sm text-red-900">
          {error}
        </p>
      )}

      {loading ? (
        <p role="status" className="text-sm text-gray-700">Loading offline materials…</p>
      ) : materials.length === 0 ? (
        <div className="rounded-xl border border-dashed border-gray-300 bg-white p-8 text-center">
          <FaBookOpen className="mx-auto text-3xl text-gray-500" aria-hidden="true" />
          <h2 className="mt-3 font-semibold text-gray-900">No materials saved offline</h2>
          <p className="mt-1 text-sm text-gray-700">
            Open My Purchases while connected and choose “Save offline” on a material.
          </p>
          <Link
            href="/dashboard/purchases"
            className="mt-4 inline-flex min-h-10 items-center rounded-lg bg-blue-800 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-900"
          >
            View purchases
          </Link>
        </div>
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {materials.map((material) => (
            <li key={material.id} className="rounded-xl border border-gray-200 bg-white p-5 shadow-sm">
              <h2 className="font-semibold text-gray-950">{material.title}</h2>
              <p className="mt-1 text-xs text-gray-700">
                Saved {new Date(material.savedAt).toLocaleDateString()}
              </p>
              <div className="mt-4 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => openMaterial(material.materialId)}
                  className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-blue-800 px-3 py-2 text-sm font-semibold text-white hover:bg-blue-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-800"
                >
                  {isPdf(material) ? <FaBookOpen aria-hidden="true" /> : <FaDownload aria-hidden="true" />}
                  {isPdf(material) ? "Read offline" : "Open file"}
                </button>
                <button
                  type="button"
                  onClick={() => deleteMaterial(material.materialId)}
                  aria-label={`Remove ${material.title} from offline library`}
                  className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-gray-300 px-3 py-2 text-sm font-semibold text-gray-800 hover:bg-gray-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-800"
                >
                  <FaTrash aria-hidden="true" />
                  Remove
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}

      {openedMaterial && openedUrl && isPdf(openedMaterial) && (
        <section aria-labelledby="offline-reader-title" className="rounded-xl border border-gray-300 bg-white p-3 sm:p-5">
          <h2 id="offline-reader-title" className="mb-3 font-semibold text-gray-950">
            Reading: {openedMaterial.title}
          </h2>
          <iframe
            title={`Offline reader for ${openedMaterial.title}`}
            src={openedUrl}
            className="h-[70vh] w-full rounded-lg border border-gray-300"
          />
        </section>
      )}
      {openedMaterial && openedUrl && !isPdf(openedMaterial) && (
        <section aria-labelledby="offline-file-title" className="rounded-xl border border-gray-300 bg-white p-5">
          <h2 id="offline-file-title" className="font-semibold text-gray-950">
            Offline file: {openedMaterial.title}
          </h2>
          <p className="mt-1 text-sm text-gray-700">
            Open this saved file with a reader that supports its format.
          </p>
          <a
            href={openedUrl}
            download={openedMaterial.fileName}
            className="mt-3 inline-flex min-h-10 items-center rounded-lg bg-blue-800 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-900"
          >
            Open or download file
          </a>
        </section>
      )}
    </section>
  );
}
