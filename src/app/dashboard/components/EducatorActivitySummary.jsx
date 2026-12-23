"use client";

import { FiActivity, FiUploadCloud, FiTrendingUp, FiDollarSign } from "react-icons/fi";
import useEarningsData from "@/hooks/useEarningsData";

export default function EducatorActivitySummary() {
  const { data, isLoading, error } = useEarningsData("30d");

  if (isLoading) {
    return <div role="status" className="bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 rounded-xl p-6 animate-pulse mt-8">Loading educator activity…</div>;
  }
  if (error) {
    return <div role="alert" className="bg-white dark:bg-gray-900 border border-red-200 rounded-xl p-6 mt-8 text-red-600">Unable to load educator activity. Please try again later.</div>;
  }

  const stats = [
    ["Total Resources", data?.uploadCount || 0],
    ["Learner Interest", data?.learnerInterest || 0],
    ["Recent Views", data?.materialActivity || 0],
    ["Revenue", `$${Number(data?.totalRevenue || 0).toFixed(2)}`],
  ];
  if (!data?.hasActivity && stats.every(([, value]) => value === 0 || value === "$0.00")) {
    return <div className="bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 rounded-xl p-8 text-center mt-8"><FiUploadCloud className="w-12 h-12 text-gray-300 mx-auto mb-4" /><h3 className="text-xl font-bold mb-2">No activity yet</h3><p className="text-gray-500">Your real activity will appear here after publishing or selling a resource.</p></div>;
  }

  return <div className="bg-gradient-to-br from-indigo-50 to-blue-50 dark:from-indigo-950/30 dark:to-blue-950/30 border border-indigo-100 dark:border-indigo-900/50 rounded-xl p-6 mt-8">
    <div className="flex items-center justify-between mb-6"><h2 className="text-xl font-bold flex items-center text-indigo-900 dark:text-indigo-100"><FiActivity className="mr-2" /> Educator Activity Summary</h2><span className="text-sm px-3 py-1 bg-indigo-100 dark:bg-indigo-900 text-indigo-700 dark:text-indigo-300 rounded-full font-medium">Last 30 Days</span></div>
    <div className="grid grid-cols-2 md:grid-cols-4 gap-4">{stats.map(([label, value], index) => <div key={label} className="bg-white dark:bg-gray-900 rounded-lg p-4 shadow-sm border border-gray-100 dark:border-gray-800"><div className="text-gray-500 dark:text-gray-400 text-sm mb-1 font-medium">{label}</div><div className="text-2xl font-bold flex items-center">{typeof value === "number" ? value.toLocaleString() : value}{index === 2 && <FiTrendingUp className="ml-2 text-green-500 text-sm" />}{index === 3 && <FiDollarSign className="ml-1 text-green-500 text-sm" />}</div></div>)}</div>
  </div>;
}
