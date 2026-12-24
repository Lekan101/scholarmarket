import { handleDownload } from "@/lib/downloads/handler";
export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export async function GET(request) { return handleDownload(request, new URL(request.url).searchParams.get("materialId")); }
