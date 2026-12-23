import { handleDownload } from "@/lib/downloads/handler";
export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export async function GET(request, { params }) { return handleDownload(request, (await params).id, { stream: true }); }
