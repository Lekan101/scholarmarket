'use client';

import { useState } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { AnimatePresence, motion } from 'framer-motion';
import { FaExchangeAlt, FaStar, FaTimes } from 'react-icons/fa';
import { useCart } from '@/hooks/useCart';
import useFocusTrap from '@/hooks/useFocusTrap';
import { useComparison } from '@/hooks/useComparison';
import { useToast } from '@/hooks/useToast';

function getId(item) {
  return item._id || item.id;
}

function getFormat(item) {
  const fileType = item.fileType || item.contentType;
  if (fileType) return String(fileType).replace(/^.*\//, '').toUpperCase();
  const fileName = item.fileName || item.storageKey || item.title || '';
  return fileName.match(/\.([a-z0-9]+)$/i)?.[1]?.toUpperCase() || 'Unknown';
}

function getTopics(item) {
  const topics = item.topicsCovered || item.topics || item.tags;
  if (Array.isArray(topics) && topics.length > 0) return topics.join(', ');
  if (typeof topics === 'string' && topics.trim()) return topics;
  return item.subject || item.category || 'Not specified';
}

function getRating(item) {
  const rating = Number(item.averageScore ?? item.rating);
  return Number.isFinite(rating) && rating > 0 ? `${rating.toFixed(1)} / 5` : 'Not rated';
}

const COMPARISON_ROWS = [
  { label: 'Author', value: (item) => item.author || item.creatorName || 'Anonymous' },
  {
    label: 'Pages / Duration',
    value: (item) => item.pages ? `${item.pages} pages` : item.duration || 'Not specified',
  },
  { label: 'Price', value: (item) => item.price == null ? 'Not listed' : `${item.price} XLM` },
  { label: 'Format', value: getFormat },
  { label: 'Rating', value: getRating },
  { label: 'Topics Covered', value: getTopics },
  {
    label: 'License Type',
    value: (item) => item.licenseType || item.usageRights || 'Not specified',
  },
];

function shareableItem(item) {
  return {
    id: getId(item),
    title: item.title,
    author: item.author,
    creatorName: item.creatorName,
    pages: item.pages,
    duration: item.duration,
    price: item.price,
    fileType: item.fileType,
    fileName: item.fileName,
    storageKey: item.storageKey,
    averageScore: item.averageScore,
    rating: item.rating,
    topicsCovered: item.topicsCovered,
    topics: item.topics,
    tags: item.tags,
    subject: item.subject,
    category: item.category,
    licenseType: item.licenseType,
    usageRights: item.usageRights,
    image: item.image,
    thumbnailUrl: item.thumbnailUrl,
    coverImageUrl: item.coverImageUrl,
  };
}

export default function ComparisonMatrix() {
  const {
    comparedItems,
    isModalOpen,
    removeFromComparison,
    closeComparisonModal,
  } = useComparison();
  const { addToCart } = useCart();
  const toast = useToast();
  const [sharing, setSharing] = useState(false);
  const modalRef = useFocusTrap(isModalOpen, closeComparisonModal);

  if (comparedItems.length === 0) return null;

  const handleShare = async () => {
    setSharing(true);
    try {
      const url = new URL('/compare', window.location.origin);
      url.searchParams.set('items', JSON.stringify(comparedItems.map(shareableItem)));
      await navigator.clipboard.writeText(url.toString());
      toast.show({
        title: 'Comparison link copied',
        message: 'Anyone with the link can view this selection.',
        type: 'success',
      });
    } catch (error) {
      console.error('Unable to copy the comparison link:', error);
      toast.show({
        title: 'Unable to copy link',
        message: 'Your browser could not access the clipboard. Please try again.',
        type: 'error',
      });
    } finally {
      setSharing(false);
    }
  };

  const rows = COMPARISON_ROWS.map((row) => {
    const values = comparedItems.map((item) => String(row.value(item)));
    return {
      ...row,
      values,
      hasDifferences: new Set(values).size > 1,
    };
  });

  return (
    <AnimatePresence>
      {isModalOpen && (
        <div className="fixed inset-0 z-[120] flex items-center justify-center p-3 sm:p-6">
          <motion.button
            type="button"
            initial={{ opacity: 0 }}
            animate={{ opacity: 0.65 }}
            exit={{ opacity: 0 }}
            className="absolute inset-0 bg-slate-950"
            aria-label="Close comparison"
            onClick={closeComparisonModal}
          />
          <motion.section
            ref={modalRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="comparison-title"
            tabIndex={-1}
            initial={{ opacity: 0, scale: 0.97, y: 16 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97, y: 16 }}
            transition={{ type: 'spring', damping: 28, stiffness: 220 }}
            className="relative z-10 flex max-h-[92vh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900"
          >
            <header className="flex items-start justify-between gap-4 border-b border-slate-200 bg-slate-50 px-4 py-4 dark:border-slate-800 dark:bg-slate-900/50 sm:px-6">
              <div>
                <h2 id="comparison-title" className="text-lg font-bold text-slate-900 dark:text-slate-100">
                  Learning material comparison
                </h2>
                <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
                  Differences are highlighted. Compare up to four materials.
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <button
                  type="button"
                  onClick={handleShare}
                  disabled={sharing}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-white disabled:opacity-60 dark:border-slate-700 dark:text-slate-100 dark:hover:bg-slate-800"
                >
                  {sharing ? 'Copying…' : 'Copy share link'}
                </button>
                <button
                  type="button"
                  onClick={closeComparisonModal}
                  className="rounded-lg p-2 text-slate-500 hover:bg-slate-200 hover:text-slate-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-600 dark:hover:bg-slate-800 dark:hover:text-white"
                  aria-label="Close Comparison"
                >
                  <FaTimes aria-hidden="true" />
                </button>
              </div>
            </header>

            <div className="flex-1 overflow-auto p-3 sm:p-6">
              <table className="w-full min-w-[760px] border-collapse text-left">
                <caption className="sr-only">
                  Comparison of {comparedItems.length} educational materials
                </caption>
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800">
                    <th scope="col" className="w-40 py-3 pr-3 text-xs font-bold uppercase text-slate-500">
                      Details
                    </th>
                    {comparedItems.map((item) => {
                      const id = getId(item);
                      return (
                        <th key={id} scope="col" className="min-w-52 px-3 py-3 align-top">
                          <div className="flex h-full flex-col gap-3">
                            <div className="relative h-28 overflow-hidden rounded-xl bg-slate-100">
                              <Image
                                src={item.image || item.thumbnailUrl || item.coverImageUrl || '/images/image1.jpg'}
                                alt={`${item.title || 'Material'} cover`}
                                fill
                                className="object-cover"
                              />
                              <button
                                type="button"
                                onClick={() => removeFromComparison(id)}
                                aria-label={`Remove ${item.title || 'material'} from comparison`}
                                className="absolute right-2 top-2 rounded-full bg-slate-950/80 p-2 text-white hover:bg-rose-600 focus-visible:outline focus-visible:outline-2 focus-visible:outline-white"
                              >
                                <FaTimes aria-hidden="true" />
                              </button>
                            </div>
                            <h3 className="line-clamp-2 text-sm font-bold text-slate-900 dark:text-slate-100">
                              {item.title || 'Untitled material'}
                            </h3>
                          </div>
                        </th>
                      );
                    })}
                    {Array.from({ length: 4 - comparedItems.length }, (_, index) => (
                      <th key={`empty-${index}`} scope="col" className="min-w-52 px-3 py-3">
                        <div className="flex h-28 items-center justify-center rounded-xl border border-dashed border-slate-300 text-center text-xs text-slate-500 dark:border-slate-700">
                          Add a material from the marketplace
                        </div>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {rows.map((row) => (
                    <tr key={row.label}>
                      <th scope="row" className="py-4 pr-3 text-xs font-bold uppercase text-slate-500">
                        {row.label}
                      </th>
                      {row.values.map((value, index) => (
                        <td
                          key={getId(comparedItems[index])}
                          className={`px-3 py-4 text-sm text-slate-700 dark:text-slate-200 ${
                            row.hasDifferences ? 'bg-amber-50 font-semibold dark:bg-amber-950/30' : ''
                          }`}
                        >
                          {row.label === 'Rating' && value !== 'Not rated' && (
                            <FaStar className="mr-1 inline text-amber-500" aria-hidden="true" />
                          )}
                          {value}
                        </td>
                      ))}
                      {Array.from({ length: 4 - comparedItems.length }, (_, index) => (
                        <td key={`empty-${row.label}-${index}`} className="px-3 py-4 text-slate-300">
                          —
                        </td>
                      ))}
                    </tr>
                  ))}
                  <tr>
                    <th scope="row" className="py-4 pr-3 text-xs font-bold uppercase text-slate-500">
                      Purchase
                    </th>
                    {comparedItems.map((item) => (
                      <td key={getId(item)} className="px-3 py-4">
                        <div className="flex flex-col items-start gap-2">
                          <button
                            type="button"
                            onClick={() => addToCart(item)}
                            className="rounded-lg bg-blue-700 px-3 py-2 text-xs font-bold text-white hover:bg-blue-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700"
                          >
                            Add to cart
                          </button>
                          <Link
                            href={`/marketplace/${getId(item)}`}
                            onClick={closeComparisonModal}
                            className="text-xs font-semibold text-blue-700 underline hover:text-blue-900 dark:text-blue-300"
                          >
                            View material
                          </Link>
                        </div>
                      </td>
                    ))}
                    {Array.from({ length: 4 - comparedItems.length }, (_, index) => (
                      <td key={`empty-purchase-${index}`} className="px-3 py-4 text-slate-300">—</td>
                    ))}
                  </tr>
                </tbody>
              </table>
            </div>

            <footer className="flex justify-end border-t border-slate-200 bg-slate-50 px-4 py-3 dark:border-slate-800 dark:bg-slate-900/30 sm:px-6">
              <button
                type="button"
                onClick={closeComparisonModal}
                className="inline-flex items-center gap-2 rounded-lg bg-slate-200 px-4 py-2 text-sm font-bold text-slate-800 hover:bg-slate-300 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
              >
                <FaExchangeAlt aria-hidden="true" />
                Close comparison
              </button>
            </footer>
          </motion.section>
        </div>
      )}
    </AnimatePresence>
  );
}
