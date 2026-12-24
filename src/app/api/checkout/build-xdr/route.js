export const dynamic = "force-dynamic";

import { NextResponse } from "next/server";
import { TransactionBuilder, Operation, Asset } from "@stellar/stellar-sdk";
import { getUserFromCookie } from "@/lib/api/auth";
import { loadAccount, checkBuyerTrustline } from "@/lib/stellar/horizonClient";
import { calculateDynamicFee } from "@/lib/stellar/checkoutService";
import { NETWORK_PASSPHRASE, ACCEPTED_ASSET, isMainnet } from "@/lib/config/chain";
import logger from "@/lib/logger";
import {
  estimateStrictReceive,
  buildStrictReceiveOperation,
  resolveAsset,
  parseSlippageTolerance,
} from '@/lib/stellar/pathPayment';
import { loadCheckoutIntent } from '@/lib/checkout/intents';
import {
  checkoutMemoHash,
  createCheckoutMemo,
} from '@/lib/stellar/checkoutMemo';

const PLATFORM_ADDRESS = process.env.STELLAR_PLATFORM_ADDRESS || process.env.STELLAR_ADMIN_PUBLIC_KEY;

function badRequest(error, status = 400) {
  return NextResponse.json(
    { error: error.code || error.message, code: error.code || error.message, detail: error.message },
    { status },
  );
}

/**
 * POST /api/checkout/build-xdr
 *
 * Builds an unsigned Stellar transaction XDR for a checkout payment. When a
 * checkoutId is supplied, the matching intent is loaded server-side and its
 * hash memo is attached so Horizon payments can be tied back to that intent.
 */
export async function POST(req) {
  try {
    const user = await getUserFromCookie(req);
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = await req.json();
    const {
      buyerAddress,
      amount,
      asset,
      sourceAsset,
      destinationAsset,
      slippageTolerance,
      checkoutId,
    } = body;

    if (!buyerAddress) {
      return NextResponse.json({ error: "Missing buyerAddress" }, { status: 400 });
    }

    if (!amount || !(Number.parseFloat(amount) > 0)) {
      return NextResponse.json({ error: "Invalid amount" }, { status: 400 });
    }

    const assetCode = sourceAsset || asset || ACCEPTED_ASSET;
    const receiveAssetCode = destinationAsset || assetCode;

    let source;
    try {
      source = resolveAsset(assetCode);
      resolveAsset(receiveAssetCode);
    } catch (err) {
      if (err.code === 'unsupported_asset') return badRequest(err);
      throw err;
    }
    const issuerAddress = source.issuer;

    let slippage;
    try {
      slippage = parseSlippageTolerance(slippageTolerance);
    } catch (err) {
      return badRequest(err);
    }

    let checkoutIntent = null;
    if (checkoutId !== undefined && checkoutId !== null && checkoutId !== '') {
      checkoutIntent = await loadCheckoutIntent(checkoutId);
      if (!checkoutIntent) {
        return NextResponse.json(
          { error: "Checkout intent not found", code: "checkout_not_found" },
          { status: 404 },
        );
      }
      const intentBuyer = checkoutIntent.buyerAddress
        ? String(checkoutIntent.buyerAddress).trim().toUpperCase()
        : null;
      if (intentBuyer && intentBuyer !== buyerAddress.trim().toUpperCase()) {
        return NextResponse.json(
          { error: "Checkout intent does not belong to this buyer", code: "checkout_buyer_mismatch" },
          { status: 403 },
        );
      }
    }

    if (!PLATFORM_ADDRESS) {
      logger.error("STELLAR_PLATFORM_ADDRESS or STELLAR_ADMIN_PUBLIC_KEY is not configured");
      return NextResponse.json(
        { error: "Payment destination not configured" },
        { status: 500 },
      );
    }

    const trustline = assetCode === 'XLM'
      ? { hasTrustline: true }
      : await checkBuyerTrustline(buyerAddress, assetCode, issuerAddress);
    if (!trustline.hasTrustline) {
      return NextResponse.json(
        {
          error: "Missing trustline",
          detail: `You need to establish a trustline for ${assetCode} before paying.`,
          code: "missing_trustline",
          issuer: issuerAddress,
        },
        { status: 400 },
      );
    }

    const account = await loadAccount(buyerAddress);
    const { feeStroops } = await calculateDynamicFee();

    const amountStr = Number.parseFloat(amount).toFixed(7);

    const pathPayment = sourceAsset && destinationAsset && sourceAsset !== destinationAsset;
    let operation;
    if (pathPayment) {
      const quote = await estimateStrictReceive({
        destinationAsset: receiveAssetCode,
        destinationAmount: amountStr,
        sourceAsset: assetCode,
      });
      operation = buildStrictReceiveOperation({
        buyerAddress,
        destinationAddress: PLATFORM_ADDRESS,
        quote,
        slippage,
      });
    } else {
      const stellarAsset = assetCode === "XLM"
        ? Asset.native()
        : new Asset(assetCode, issuerAddress);
      operation = Operation.payment({
        destination: PLATFORM_ADDRESS,
        asset: stellarAsset,
        amount: amountStr,
      });
    }

    const builder = new TransactionBuilder(account, {
      fee: String(feeStroops),
      networkPassphrase: NETWORK_PASSPHRASE,
    })
      .addOperation(operation)
      .setTimeout(300);

    const memoId = checkoutIntent ? (checkoutIntent.checkoutId || checkoutIntent._id || checkoutId) : null;
    if (memoId) {
      builder.addMemo(await createCheckoutMemo(memoId));
    }

    const tx = builder.build();
    const unsignedXdr = tx.toXDR();

    const explorerBaseUrl = isMainnet
      ? "https://stellar.expert/explorer/public/tx"
      : "https://stellar.expert/explorer/testnet/tx";

    return NextResponse.json({
      unsignedXdr,
      networkPassphrase: NETWORK_PASSPHRASE,
      explorerBaseUrl,
      pathPayment,
      checkoutId: memoId ? String(memoId) : null,
      memoType: memoId ? 'hash' : null,
      checkoutMemo: memoId ? checkoutMemoHash(memoId) : null,
    });
  } catch (err) {
    logger.error({ err: err.message }, "POST /api/checkout/build-xdr failed");

    if (err.message?.includes("Account not found")) {
      return NextResponse.json(
        {
          error: "Account not found",
          detail: "Your Stellar account has not been funded yet. Send some XLM to your address first.",
          code: "account_not_found",
        },
        { status: 400 },
      );
    }

    if (err.code === 'upstream_error') {
      return NextResponse.json(
        { error: "Payment path service unavailable", code: "upstream_error" },
        { status: 502 },
      );
    }

    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}
