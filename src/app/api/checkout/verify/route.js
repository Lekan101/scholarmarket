export const dynamic = "force-dynamic";

import { NextResponse } from "next/server";
import { getUserFromCookie } from "@/lib/api/auth";
import { verifyWalletAddressMatch } from "@/lib/stellar/checkoutService";
import { getDb } from "@/lib/mongodb";
import logger from "@/lib/logger";
import { loadCheckoutIntent } from "@/lib/checkout/intents";
import {
  checkoutMemoHash,
  memoMatchesCheckout,
} from "@/lib/stellar/checkoutMemo";
import { getTransaction } from "@/lib/stellar/horizonClient";

/**
 * Extract refresh token from request cookies.
 */
function getRefreshTokenFromCookie(request) {
  const cookieHeader = request.headers.get("cookie") || "";
  const match = cookieHeader.match(/(?:^|;\s*)refresh_token=([^;]+)/);
  return match ? decodeURIComponent(match[1]) : null;
}

/**
 * Parse a signed transaction envelope and check that its hash memo matches
 * the memo derived from the checkout intent.
 */
async function transactionMemoMatches(signedXdr, checkoutId) {
  try {
    const [{ TransactionBuilder }, { NETWORK_PASSPHRASE }] = await Promise.all([
      import('@stellar/stellar-sdk'),
      import('@/lib/config/chain'),
    ]);
    const tx = TransactionBuilder.fromXDR(signedXdr, NETWORK_PASSPHRASE);
    return memoMatchesCheckout(tx.memo, checkoutId);
  } catch {
    return false;
  }
}

/**
 * POST /api/checkout/verify
 *
 * Verifies that the wallet address in the signed transaction payload matches
 * the address stored in the user's JWT session.  Blocks submission and
 * returns a 403 if the addresses differ, defending against address-spoofing.
 *
 * Body:
 *   { payloadAddress: string }   — Stellar G-address extracted from the signed payload
 *
 * Session state persists server-side in Redis keyed by refresh token;
 * repeated mismatches clear the session and revoke the refresh token.
 */
export async function POST(req) {
  try {
    const user = await getUserFromCookie(req);
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = await req.json().catch(() => ({}));
    const { payloadAddress, checkoutId, signedXdr, transactionHash } = body;

    if (!payloadAddress || typeof payloadAddress !== "string") {
      return NextResponse.json(
        { error: "Missing payloadAddress in request body" },
        { status: 400 },
      );
    }

    const sessionAddress =
      user.walletAddress || user.address || user.publicKey || "";

    if (!sessionAddress) {
      logger.warn(
        { userId: user.id },
        "Checkout verify: session has no wallet address",
      );
      return NextResponse.json(
        { error: "Session wallet address not found" },
        { status: 400 },
      );
    }

    // Optional checkout correlation: when a payment proof is supplied, verify
    // that its hash memo matches the intent instead of relying on amount/time.
    let memoVerification = null;
    if (checkoutId !== undefined && checkoutId !== null && checkoutId !== '') {
      if (!signedXdr && !transactionHash) {
        return NextResponse.json(
          { error: 'signedXdr or transactionHash is required to verify a checkout memo' },
          { status: 400 },
        );
      }

      const intent = await loadCheckoutIntent(checkoutId);
      if (!intent) {
        return NextResponse.json(
          { error: 'Checkout intent not found', code: 'checkout_not_found' },
          { status: 404 },
        );
      }

      const intentBuyer = intent.buyerAddress
        ? String(intent.buyerAddress).trim().toUpperCase()
        : null;
      if (intentBuyer && intentBuyer !== sessionAddress.trim().toUpperCase()) {
        return NextResponse.json(
          { error: 'Checkout intent does not belong to this session', code: 'checkout_buyer_mismatch' },
          { status: 403 },
        );
      }

      const intentId = intent.checkoutId || intent._id || checkoutId;
      let memoMatched = false;
      if (signedXdr) {
        memoMatched = await transactionMemoMatches(signedXdr, intentId);
      } else {
        try {
          const record = await getTransaction(transactionHash);
          memoMatched = memoMatchesCheckout(record.memo, intentId, record.memo_type);
        } catch (err) {
          logger.error({ err: err.message }, 'Checkout verify: Horizon transaction lookup failed');
          return NextResponse.json(
            { error: 'Transaction lookup service unavailable', code: 'upstream_error' },
            { status: 502 },
          );
        }
      }

      if (!memoMatched) {
        return NextResponse.json(
          { error: 'Payment memo does not match checkout intent', code: 'memo_mismatch' },
          { status: 403 },
        );
      }

      memoVerification = {
        checkoutId: String(intentId),
        checkoutMemo: checkoutMemoHash(intentId),
      };
    }

    // Extract refresh token to use as session identifier for counter persistence
    const refreshToken = getRefreshTokenFromCookie(req);
    const sessionId = refreshToken || user.sub || user.id;

    // Verify wallet address; counter persists in Redis keyed by sessionId
    const result = await verifyWalletAddressMatch({
      sessionAddress,
      payloadAddress,
      sessionId,
    });

    if (!result.valid) {
      logger.warn(
        {
          sessionAddress,
          payloadAddress,
          warnings: result.warnings,
          clearSession: result.clearSession,
        },
        "Checkout verify: wallet address mismatch blocked submission",
      );

      if (result.clearSession) {
        // Session exceeded warning threshold: revoke refresh token and clear cookies
        const response = NextResponse.json(
          {
            error:
              "Wallet address mismatch — session cleared due to repeated violations",
            clearSession: true,
          },
          { status: 403 },
        );

        // Clear auth cookies
        response.cookies.set("auth_token", "", {
          maxAge: 0,
          path: "/",
          httpOnly: true,
          secure: process.env.NODE_ENV === "production",
          sameSite: "strict",
        });

        response.cookies.set("refresh_token", "", {
          maxAge: 0,
          path: "/api/auth/refresh",
          httpOnly: true,
          secure: process.env.NODE_ENV === "production",
          sameSite: "strict",
        });

        // Revoke the refresh token in the database
        if (refreshToken) {
          try {
            const db = await getDb();
            await db
              .collection("refresh_tokens")
              .deleteMany({ token: refreshToken });
          } catch (dbErr) {
            logger.error(
              { err: dbErr.message },
              "Failed to revoke refresh token",
            );
          }
        }

        return response;
      }

      return NextResponse.json(
        {
          error:
            "Wallet address in signed payload does not match session wallet",
          reason: result.reason,
          warnings: result.warnings,
        },
        { status: 403 },
      );
    }

    return NextResponse.json(
      {
        valid: true,
        address: sessionAddress,
        ...(memoVerification
          ? { checkoutId: memoVerification.checkoutId, checkoutMemo: memoVerification.checkoutMemo, memoMatched: true }
          : {}),
      },
      { status: 200 },
    );
  } catch (err) {
    logger.error({ err: err.message }, "POST /api/checkout/verify error");
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}
