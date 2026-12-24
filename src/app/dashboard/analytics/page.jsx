"use client";

export const dynamic = "force-dynamic";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  FiArrowUpRight as ArrowUpRight,
  FiBarChart2 as BarChart,
  FiBookOpen as BookOpen,
  FiCheckCircle as CheckCircle,
  FiDollarSign as DollarSign,
  FiDownload,
  FiShoppingBag as ShoppingBag,
  FiStar as Star,
  FiUpload as Upload,
} from "react-icons/fi";
import { useToast } from "@/hooks/useToast";
import EmptyState from "@/components/common/EmptyState";

const RANGE_PRESETS = [
  { label: "Today", days: 1 },
  { label: "Last 7 days", days: 7 },
  { label: "Last 30 days", days: 30 },
  { label: "Last 90 days", days: 90 },
  { label: "Last year", days: 366 },
];

function getDateValue(date) {
  return date.toISOString().slice(0, 10);
}

function getRange(days) {
  const to = new Date();
  const from = new Date(to);
  from.setUTCDate(from.getUTCDate() - days + 1);
  return { from: getDateValue(from), to: getDateValue(to) };
}

function formatCurrency(value) {
  return `$${Number(value ?? 0).toFixed(2)}`;
}

function formatChartDate(value) {
  const date = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString(undefined, { month: "short", day: "numeric", timeZone: "UTC" });
}

function formatAddress(address) {
  if (!address || address === "Unknown buyer") return "Unknown buyer";
  if (address.length <= 14) return address;
  return `${address.slice(0, 6)}...${address.slice(-4)}`;
}

function Skeleton({ className }) {
  return <div aria-hidden="true" className={`animate-pulse rounded-lg bg-gray-100 ${className}`} />;
}

function StatCard({ title, value, sub, icon: Icon, color }) {
  return (
    <article className="flex min-h-32 items-start gap-4 rounded-2xl border border-gray-100 bg-white p-5 shadow-sm">
      <div className={`rounded-xl p-3 ${color}`} aria-hidden="true">
        <Icon size={20} className="text-white" />
      </div>
      <div className="min-w-0 flex-1">
        <h2 className="text-sm text-gray-600">{title}</h2>
        <p className="mt-2 text-2xl font-bold text-gray-950">{value}</p>
        {sub && (
          <p className="mt-2 flex items-center gap-1 text-xs font-medium text-gray-600">
            <ArrowUpRight size={12} aria-hidden="true" />
            {sub}
          </p>
        )}
      </div>
    </article>
  );
}

function ActivityChart({ data }) {
  const width = 800;
  const height = 240;
  const padding = { top: 18, right: 28, bottom: 42, left: 42 };
  const rows = data.length ? data : [];
  const maxMetric = Math.max(
    ...rows.flatMap((row) => [
      Number(row.revenue ?? 0),
      Number(row.orders ?? 0),
      Number(row.interest ?? 0),
      Number(row.uploads ?? 0),
    ]),
    1
  );
  const xStep = (width - padding.left - padding.right) / Math.max(rows.length - 1, 1);
  const yScale = (value) =>
    padding.top + (height - padding.top - padding.bottom) * (1 - Number(value ?? 0) / maxMetric);
  const labelEvery = Math.max(1, Math.ceil(rows.length / 7));
  const points = rows.map((row, index) => ({
    x: padding.left + index * xStep,
    y: yScale(row.revenue),
  }));
  const path = points.reduce((result, point, index) => {
    if (index === 0) return `M ${point.x},${point.y}`;
    const previous = points[index - 1];
    const midpoint = (previous.x + point.x) / 2;
    return `${result} C ${midpoint},${previous.y} ${midpoint},${point.y} ${point.x},${point.y}`;
  }, "");
  const area = points.length
    ? `${path} L ${points[points.length - 1].x},${height - padding.bottom} L ${points[0].x},${height - padding.bottom} Z`
    : "";
  const barWidth = Math.min(18, xStep / 5);

  return (
    <div>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="h-64 w-full"
        preserveAspectRatio="none"
        role="img"
        aria-labelledby="analytics-chart-title"
      >
        <title id="analytics-chart-title">Revenue and learner activity by day</title>
        <defs>
          <linearGradient id="creatorRevenueGradient" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#2563eb" stopOpacity="0.28" />
            <stop offset="100%" stopColor="#2563eb" stopOpacity="0.03" />
          </linearGradient>
        </defs>
        {[0.25, 0.5, 0.75, 1].map((tick) => {
          const y = padding.top + (height - padding.top - padding.bottom) * tick;
          return (
            <line
              key={tick}
              x1={padding.left}
              y1={y}
              x2={width - padding.right}
              y2={y}
              stroke="#e5e7eb"
              strokeWidth="1"
            />
          );
        })}
        {rows.map((row, index) => {
          const x = padding.left + index * xStep;
          const orderHeight = height - padding.bottom - yScale(row.orders);
          const interestHeight = height - padding.bottom - yScale(row.interest);
          return (
            <g key={row.day}>
              <rect
                x={x - barWidth - 2}
                y={height - padding.bottom - orderHeight}
                width={barWidth}
                height={Math.max(orderHeight, row.orders ? 2 : 0)}
                rx="4"
                fill="#059669"
              />
              <rect
                x={x + 2}
                y={height - padding.bottom - interestHeight}
                width={barWidth}
                height={Math.max(interestHeight, row.interest ? 2 : 0)}
                rx="4"
                fill="#d97706"
              />
            </g>
          );
        })}
        {area && <path d={area} fill="url(#creatorRevenueGradient)" />}
        {path && <path d={path} fill="none" stroke="#1d4ed8" strokeWidth="3" strokeLinecap="round" />}
        {points.map((point, index) => (
          <circle key={rows[index].day} cx={point.x} cy={point.y} r="4" fill="#1d4ed8" />
        ))}
        {rows.map((row, index) =>
          index % labelEvery === 0 ? (
            <text
              key={row.day}
              x={padding.left + index * xStep}
              y={height - padding.bottom + 24}
              textAnchor="middle"
              fontSize="12"
              fill="#4b5563"
            >
              {formatChartDate(row.day)}
            </text>
          ) : null
        )}
      </svg>
      <table className="sr-only">
        <caption>Daily creator revenue and activity</caption>
        <thead>
          <tr><th>Date</th><th>Revenue</th><th>Orders</th><th>Uploads</th><th>Learner interest</th></tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.day}>
              <th scope="row">{formatChartDate(row.day)}</th>
              <td>{row.revenue}</td>
              <td>{row.orders}</td>
              <td>{row.uploads}</td>
              <td>{row.interest}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="mt-3 flex flex-wrap gap-4 text-xs font-medium text-gray-700" aria-hidden="true">
        <span className="flex items-center gap-2"><span className="h-2.5 w-2.5 rounded-full bg-blue-700" />Revenue</span>
        <span className="flex items-center gap-2"><span className="h-2.5 w-2.5 rounded-full bg-emerald-700" />Orders</span>
        <span className="flex items-center gap-2"><span className="h-2.5 w-2.5 rounded-full bg-amber-700" />Learner interest</span>
      </div>
    </div>
  );
}

export default function AnalyticsPage() {
  const toast = useToast();
  const [dateRange, setDateRange] = useState(() => getRange(30));
  const [activePreset, setActivePreset] = useState(30);
  const [retryCount, setRetryCount] = useState(0);
  const [exporting, setExporting] = useState(false);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    if (!dateRange.from || !dateRange.to || dateRange.from > dateRange.to) {
      setLoading(false);
      setError("Choose a valid start and end date.");
      return undefined;
    }

    const controller = new AbortController();
    const params = new URLSearchParams({
      from: `${dateRange.from}T00:00:00.000Z`,
      to: `${dateRange.to}T23:59:59.999Z`,
    });

    setLoading(true);
    setError(null);
    fetch(`/api/creator/analytics?${params.toString()}`, { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) {
          const body = await response.json().catch(() => ({}));
          throw new Error(body.error || `Request failed (${response.status})`);
        }
        return response.json();
      })
      .then((result) => {
        if (!controller.signal.aborted) setData(result);
      })
      .catch((fetchError) => {
        if (!controller.signal.aborted) setError(fetchError.message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });

    return () => controller.abort();
  }, [dateRange.from, dateRange.to, retryCount]);

  const chartData = data?.chartData ?? [];
  const topMaterials = data?.topMaterials ?? [];
  const recentOrders = data?.recentOrders ?? [];
  const hasActivity = Boolean(data?.hasActivity);
  const cards = useMemo(() => [
    {
      title: "Total Revenue",
      value: formatCurrency(data?.totalRevenue),
      sub: "Lifetime earnings",
      icon: DollarSign,
      color: "bg-emerald-700",
    },
    {
      title: "Total Sales",
      value: String(data?.monthlySales ?? 0),
      sub: "Completed in selected range",
      icon: CheckCircle,
      color: "bg-blue-700",
    },
    {
      title: "Conversion Rate",
      value: data?.conversionRate == null ? "—" : `${Number(data.conversionRate).toFixed(1)}%`,
      sub: `${Number(data?.totalViews ?? 0).toLocaleString()} material views`,
      icon: BookOpen,
      color: "bg-slate-800",
    },
    {
      title: "Average Rating",
      value: data?.averageRating == null ? "—" : `${Number(data.averageRating).toFixed(1)} / 5`,
      sub: data?.averageRating == null ? "No ratings yet" : "Across rated materials",
      icon: Star,
      color: "bg-amber-700",
    },
  ], [data]);

  const choosePreset = (days) => {
    setDateRange(getRange(days));
    setActivePreset(days);
  };

  const exportCsv = async () => {
    if (exporting) return;
    if (!dateRange.from || !dateRange.to || dateRange.from > dateRange.to) {
      toast.show({ title: "Invalid date range", message: "Choose a valid start and end date.", type: "error" });
      return;
    }

    setExporting(true);
    try {
      const params = new URLSearchParams({
        from: `${dateRange.from}T00:00:00.000Z`,
        to: `${dateRange.to}T23:59:59.999Z`,
      });
      const response = await fetch(`/api/creator/analytics/export?${params.toString()}`);
      if (!response.ok) {
        const body = await response.json().catch(() => ({}));
        throw new Error(body.error || `Export failed (${response.status})`);
      }
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `scholarmarket-analytics-${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      toast.show({ title: "Export ready", message: "Your analytics CSV has been downloaded.", type: "success" });
    } catch (exportError) {
      toast.show({ title: "Export failed", message: exportError.message, type: "error" });
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="space-y-8">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-gray-950">Creator Analytics</h1>
          <p className="mt-1 text-sm text-gray-600">
            Review revenue, sales, material performance, and learner activity.
          </p>
        </div>
        <Link
          href="/dashboard/upload"
          className="inline-flex min-h-10 items-center justify-center gap-2 rounded-full border border-gray-300 bg-white px-4 py-2 text-sm font-semibold text-gray-800 shadow-sm hover:bg-gray-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700"
        >
          <Upload size={16} aria-hidden="true" />
          Upload material
        </Link>
      </header>

      <section aria-label="Analytics date range" className="space-y-3">
        <div className="flex flex-wrap gap-2" role="group" aria-label="Choose a date range">
          {RANGE_PRESETS.map((preset) => (
            <button
              key={preset.days}
              type="button"
              aria-pressed={activePreset === preset.days}
              onClick={() => choosePreset(preset.days)}
              className={`min-h-10 rounded-full border px-4 py-2 text-sm font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700 ${
                activePreset === preset.days
                  ? "border-blue-800 bg-blue-800 text-white"
                  : "border-gray-300 bg-white text-gray-800 hover:bg-gray-50"
              }`}
            >
              {preset.label}
            </button>
          ))}
          <button
            type="button"
            aria-pressed={activePreset === null}
            onClick={() => setActivePreset(null)}
            className={`min-h-10 rounded-full border px-4 py-2 text-sm font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700 ${
              activePreset === null
                ? "border-blue-800 bg-blue-800 text-white"
                : "border-gray-300 bg-white text-gray-800 hover:bg-gray-50"
            }`}
          >
            Custom range
          </button>
        </div>
        <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:items-end">
          <label className="text-xs font-semibold text-gray-700">
            From
            <input
              type="date"
              value={dateRange.from}
              max={dateRange.to}
              onChange={(event) => {
                setActivePreset(null);
                setDateRange((current) => ({ ...current, from: event.target.value }));
              }}
              className="mt-1 block min-h-10 rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-700"
            />
          </label>
          <label className="text-xs font-semibold text-gray-700">
            To
            <input
              type="date"
              value={dateRange.to}
              min={dateRange.from}
              onChange={(event) => {
                setActivePreset(null);
                setDateRange((current) => ({ ...current, to: event.target.value }));
              }}
              className="mt-1 block min-h-10 rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-700"
            />
          </label>
          <button
            type="button"
            onClick={exportCsv}
            disabled={exporting || !data}
            className="inline-flex min-h-10 items-center justify-center gap-2 rounded-full bg-slate-950 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700 disabled:cursor-not-allowed disabled:opacity-60"
          >
            <FiDownload size={16} aria-hidden="true" />
            {exporting ? "Exporting…" : "Export CSV"}
          </button>
        </div>
      </section>

      {error && (
        <div className="flex flex-col gap-3 rounded-xl border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-900 sm:flex-row sm:items-center sm:justify-between" role="alert">
          <span>{error}</span>
          <button
            type="button"
            onClick={() => setRetryCount((count) => count + 1)}
            className="font-semibold underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-800"
          >
            Try again
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 xl:grid-cols-4">
        {loading
          ? Array.from({ length: 4 }).map((_, index) => <Skeleton key={index} className="h-32" />)
          : cards.map((card) => <StatCard key={card.title} {...card} />)}
      </div>

      {!loading && !error && !hasActivity && (
        <EmptyState
          icon={<BarChart size={24} aria-hidden="true" />}
          title="No creator activity yet"
          description="Publish a material to start tracking learner interest, ratings, and completed sales."
          primaryAction={{ label: "Upload material", href: "/dashboard/upload", icon: <Upload size={16} /> }}
          secondaryAction={{ label: "Browse marketplace", href: "/marketplace" }}
        />
      )}

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1.35fr)_minmax(320px,0.65fr)]">
        <section className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm sm:p-6" aria-labelledby="performance-trend-title">
          <div className="mb-5 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 id="performance-trend-title" className="text-base font-semibold text-gray-950">Performance trend</h2>
              <p className="text-sm text-gray-700">Revenue, orders, uploads, and learner saves for the selected dates.</p>
            </div>
            <span className="inline-flex w-fit items-center gap-2 rounded-full bg-blue-50 px-3 py-1 text-xs font-semibold text-blue-900">
              <BarChart size={14} aria-hidden="true" />
              {chartData.length} days
            </span>
          </div>
          {loading ? <Skeleton className="h-64 w-full" /> : <ActivityChart data={chartData} />}
        </section>

        <section className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm sm:p-6" aria-labelledby="order-health-title">
          <h2 id="order-health-title" className="text-base font-semibold text-gray-950">Order health</h2>
          <div className="mt-5 space-y-4">
            {loading ? (
              <><Skeleton className="h-20" /><Skeleton className="h-20" /><Skeleton className="h-20" /></>
            ) : (
              <>
                <div className="rounded-xl bg-emerald-50 p-4">
                  <p className="text-sm font-medium text-emerald-900">Completed orders (all time)</p>
                  <p className="mt-2 text-3xl font-bold text-emerald-950">{data?.completedOrders ?? 0}</p>
                </div>
                <div className="rounded-xl bg-amber-50 p-4">
                  <p className="text-sm font-medium text-amber-900">Pending or indexing</p>
                  <p className="mt-2 text-3xl font-bold text-amber-950">
                    {(data?.pendingCount ?? 0) + (data?.indexingCount ?? 0)}
                  </p>
                </div>
                <div className="rounded-xl bg-blue-50 p-4">
                  <p className="text-sm font-medium text-blue-900">Lifetime revenue</p>
                  <p className="mt-2 text-3xl font-bold text-blue-950">{formatCurrency(data?.totalRevenue)}</p>
                </div>
              </>
            )}
          </div>
        </section>
      </div>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        <section className="overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-sm" aria-labelledby="top-materials-title">
          <div className="border-b border-gray-200 p-5 sm:p-6">
            <h2 id="top-materials-title" className="text-base font-semibold text-gray-950">Top materials</h2>
          </div>
          {loading ? (
            <div className="space-y-3 p-5 sm:p-6">{Array.from({ length: 5 }).map((_, index) => <Skeleton key={index} className="h-10 w-full" />)}</div>
          ) : topMaterials.length === 0 ? (
            <p className="p-8 text-center text-sm text-gray-700">No material performance to show yet. Publish a material to get started.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[560px] text-sm">
                <thead>
                  <tr className="border-b border-gray-200 text-left text-gray-700">
                    <th scope="col" className="px-5 py-3 font-semibold">Material</th>
                    <th scope="col" className="px-5 py-3 text-right font-semibold">Interest</th>
                    <th scope="col" className="px-5 py-3 text-right font-semibold">Orders</th>
                    <th scope="col" className="px-5 py-3 text-right font-semibold">Revenue</th>
                  </tr>
                </thead>
                <tbody>
                  {topMaterials.map((material) => (
                    <tr key={material.id} className="border-b border-gray-100 last:border-0">
                      <th scope="row" className="px-5 py-4 text-left">
                        <p className="max-w-[260px] truncate font-semibold text-gray-900">{material.name}</p>
                        <p className="mt-1 text-xs capitalize text-gray-700">{material.visibility}</p>
                      </th>
                      <td className="px-5 py-4 text-right text-gray-800">{material.learnerInterest}</td>
                      <td className="px-5 py-4 text-right text-gray-800">{material.completedOrders}</td>
                      <td className="px-5 py-4 text-right font-semibold text-blue-800">{material.revenue}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section className="overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-sm" aria-labelledby="recent-orders-title">
          <div className="border-b border-gray-200 p-5 sm:p-6">
            <h2 id="recent-orders-title" className="text-base font-semibold text-gray-950">Recent completed orders</h2>
          </div>
          {loading ? (
            <div className="space-y-3 p-5 sm:p-6">{Array.from({ length: 5 }).map((_, index) => <Skeleton key={index} className="h-10 w-full" />)}</div>
          ) : recentOrders.length === 0 ? (
            <div className="p-8 text-center">
              <ShoppingBag className="mx-auto text-gray-500" size={28} aria-hidden="true" />
              <p className="mt-3 text-sm text-gray-700">No completed orders yet.</p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[560px] text-sm">
                <thead>
                  <tr className="border-b border-gray-200 text-left text-gray-700">
                    <th scope="col" className="px-5 py-3 font-semibold">Material</th>
                    <th scope="col" className="px-5 py-3 font-semibold">Learner</th>
                    <th scope="col" className="px-5 py-3 text-right font-semibold">Amount</th>
                    <th scope="col" className="px-5 py-3 text-right font-semibold">Date</th>
                  </tr>
                </thead>
                <tbody>
                  {recentOrders.map((order) => (
                    <tr key={order.id} className="border-b border-gray-100 last:border-0">
                      <th scope="row" className="px-5 py-4 text-left">
                        <p className="max-w-[240px] truncate font-semibold text-gray-900">{order.material}</p>
                        <p className="mt-1 capitalize text-emerald-800">{order.status}</p>
                      </th>
                      <td className="px-5 py-4 text-gray-800">{formatAddress(order.buyer)}</td>
                      <td className="px-5 py-4 text-right font-semibold text-gray-900">{order.amount}</td>
                      <td className="px-5 py-4 text-right text-gray-700">{order.date}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
