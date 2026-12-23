import { NextResponse } from "next/server";
import { getDb } from "@/lib/mongodb";

export async function POST(request) {
  try {
    const { code } = await request.json();
    if (!code || typeof code !== "string") {
      return NextResponse.json({ valid: false, message: "Voucher code is required." }, { status: 400 });
    }

    const db = await getDb();
    const voucher = await db.collection("scholarship_vouchers").findOne({
      code: code.trim().toUpperCase(),
      active: { $ne: false },
    });
    if (!voucher) {
      return NextResponse.json({ valid: false, message: "Invalid voucher code." }, { status: 200 });
    }
    if (voucher.expiresAt && new Date(voucher.expiresAt) < new Date()) {
      return NextResponse.json({ valid: false, message: "This voucher has expired." }, { status: 200 });
    }

    const subsidyPercent = Number(voucher.subsidyPercent ?? voucher.discountPercent);
    if (!Number.isFinite(subsidyPercent) || subsidyPercent <= 0 || subsidyPercent > 100) {
      return NextResponse.json({ valid: false, message: "This voucher is unavailable." }, { status: 200 });
    }

    return NextResponse.json({
      valid: true,
      code: voucher.code,
      subsidyPercent,
      sponsorName: voucher.sponsorName || voucher.organization || "Scholarship sponsor",
    });
  } catch {
    return NextResponse.json({ valid: false, message: "Unable to validate voucher." }, { status: 500 });
  }
}
