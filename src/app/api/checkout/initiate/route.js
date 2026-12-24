export const dynamic = "force-dynamic";

import { NextResponse } from 'next/server';
import { getUserFromCookie } from "@/lib/api/auth";
import { applyTaxToCheckout } from '@/lib/checkout/taxEstimator';
import { getTrustedClientIp, normalizeClaimedCountry } from '@/lib/checkout/buyerLocation';
import { applyDiscountBps, formatStroops, percentToBps, toStroops } from '@/lib/checkout/amounts';
import { getDb } from '@/lib/mongodb';
import { findMaterial, verifyDiscount } from '@/lib/checkout/discountVerifier';
import { checkBuyerTrustline } from '@/lib/stellar/horizonClient';
import { withApiHardening } from "@/lib/api/hardening";
import { withIdempotency } from "@/lib/api/idempotency";
import { API_RATE_LIMITS } from "@/lib/api/rateLimitConfig";
import { withRequestLogger } from "@/lib/logger";
import { CHECKOUT_INTENT_TTL_SECONDS } from "@/lib/db/ttl";
import { checkoutMemoHash } from '@/lib/stellar/checkoutMemo';

const handleInitiateCheckout = withIdempotency(async function initiateCheckoutHandler(req, context, requestLogger) {
  try {
    const user = await getUserFromCookie(req);
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const body = await req.json();
    // `buyerIp` and `buyerCountry` in the body are client-controlled. The IP is
    // ignored and the country is only recorded as a hint; tax is computed from
    // the location derived from the trusted proxy hop.
    const { materialId, amount, asset, buyerCountry, discountCode } = body;

    // Validate required fields
    if (!materialId) {
      return NextResponse.json({ error: 'Missing materialId' }, { status: 400 });
    }

    if (!amount || amount <= 0) {
      return NextResponse.json({ error: 'Invalid amount' }, { status: 400 });
    }

    if (!asset) {
      return NextResponse.json({ error: 'Missing asset' }, { status: 400 });
    }

    // Resolve material to verify standard pricing and prevent price tampering.
    // The price always comes from the database, never from the request.
    const material = await findMaterial(materialId);
    if (!material) {
      return NextResponse.json({ error: 'Material not found' }, { status: 404 });
    }
    const basePrice = material.price;

    // Verify discount code if supplied
    let discountPercentage = 0;
    if (discountCode) {
      const discountResult = await verifyDiscount(discountCode, materialId);
      if (discountResult.valid) {
        discountPercentage = discountResult.discountAmountPercent || 0;
      }
    }

    // Exact stroop arithmetic: discount in basis points, rounded half-up once.
    const baseStroops = toStroops(basePrice);
    const discountBps = percentToBps(discountPercentage);
    const { discountStroops, finalStroops } = applyDiscountBps(baseStroops, discountBps);
    const finalBaseAmount = Number(formatStroops(finalStroops));

    const buyerAddress = user.walletAddress || user.address || user.id;

    // Verify buyer holds an active trustline for the payment asset
    const assetCode = typeof asset === 'string' ? asset : asset.code || asset;
    const issuerAddress = typeof asset === 'object' ? asset.issuer : undefined;
    const trustlineCheck = await checkBuyerTrustline(buyerAddress, assetCode, issuerAddress);

    if (!trustlineCheck.hasTrustline) {
      return NextResponse.json({
        error: 'missing_trustline',
        message: trustlineCheck.instructions.message,
        instructions: trustlineCheck.instructions,
      }, { status: 400 });
    }

    // Derive the buyer IP from the trusted proxy hop, never from the client.
    const ipAddress = getTrustedClientIp(req.headers);
    const claimedCountry = normalizeClaimedCountry(buyerCountry);

    // Apply tax estimation to the verified and discounted base amount
    const checkoutWithTax = await applyTaxToCheckout({
      materialId,
      amount: finalBaseAmount,
      asset,
      buyerIp: ipAddress,
      buyerAddress,
    });

    const derivedCountry = checkoutWithTax.geolocation?.countryCode
      ? String(checkoutWithTax.geolocation.countryCode).toUpperCase()
      : null;

    // Store checkout intent in database for later processing
    const db = await getDb();
    const checkoutIntent = {
      materialId,
      buyerAddress,
      // Amounts are 7-decimal strings computed from integer stroops.
      originalAmount: formatStroops(baseStroops),
      discountCode: discountCode || null,
      discountPercentage,
      discountBps: Number(discountBps),
      discountAmount: formatStroops(discountStroops),
      finalBaseAmount: formatStroops(finalStroops),
      taxAmount: formatStroops(toStroops(checkoutWithTax.taxAmount)),
      taxRateBps: checkoutWithTax.taxRateBps,
      totalAmount: formatStroops(toStroops(checkoutWithTax.totalAmount)),
      asset,
      geolocation: checkoutWithTax.geolocation,
      claimedCountry,
      derivedCountry,
      countryMismatch: claimedCountry !== null && claimedCountry !== derivedCountry,
      status: 'initiated',
      createdAt: new Date(),
      expiresAt: new Date(Date.now() + CHECKOUT_INTENT_TTL_SECONDS * 1000),
    };

    const result = await db.collection('checkout_intents').insertOne(checkoutIntent);
    const checkoutId = String(result.insertedId);
    const checkoutMemo = checkoutMemoHash(checkoutId);
    await db.collection('checkout_intents').updateOne(
      { _id: result.insertedId },
      { $set: { checkoutId, checkoutMemo } },
    );

    return NextResponse.json({
      success: true,
      checkoutId,
      checkout: {
        ...checkoutWithTax,
        checkoutId,
        checkoutMemo,
        expiresAt: checkoutIntent.expiresAt,
        discountCode: checkoutIntent.discountCode,
        discountPercentage: checkoutIntent.discountPercentage,
        discountAmount: checkoutIntent.discountAmount,
        originalAmount: checkoutIntent.originalAmount,
      },
    }, { status: 201 });
  } catch (err) {
    requestLogger?.error?.({ err }, "POST /api/checkout/initiate error");
    return NextResponse.json({ error: 'Server error' }, { status: 500 });
  }
}, { route: "/api/checkout/initiate" });

/**
 * POST /api/checkout/initiate
 * Initiates a checkout with tax estimation based on buyer's geolocation
 */
export const POST = withRequestLogger(async function POST(req, context, requestLogger) {
  return withApiHardening(req, {
    route: "/api/checkout/initiate",
    rateLimit: API_RATE_LIMITS["/api/checkout/initiate"],
    key: async (request) => {
      const user = await getUserFromCookie(request);
      return user?.walletAddress || user?.address || user?.id || null;
    },
  }, async (hardeningLogger) => handleInitiateCheckout(req, context, hardeningLogger || requestLogger));
});

/**
 * GET /api/checkout/initiate
 * Get tax estimation without creating a checkout intent
 */
export const GET = withRequestLogger(async function GET(req, context, requestLogger) {
  return withApiHardening(req, {
    route: "/api/checkout/initiate",
    rateLimit: API_RATE_LIMITS["/api/checkout/initiate"],
  }, async () => {
  try {
    const { searchParams } = new URL(req.url);
    const amount = parseFloat(searchParams.get('amount'));
    const asset = searchParams.get('asset');
    const buyerIp = searchParams.get('buyerIp');
    const buyerCountry = searchParams.get('buyerCountry');

    if (!amount || amount <= 0) {
      return NextResponse.json({ error: 'Invalid amount' }, { status: 400 });
    }

    const checkoutWithTax = await applyTaxToCheckout({
      amount,
      asset,
      buyerIp,
      buyerCountry,
    });

    return NextResponse.json({
      success: true,
      estimation: checkoutWithTax,
    });
  } catch (err) {
    requestLogger.error({ err }, "GET /api/checkout/initiate error");
    return NextResponse.json({ error: 'Server error' }, { status: 500 });
  }
  });
});
