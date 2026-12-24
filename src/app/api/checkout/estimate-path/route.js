import { NextResponse } from 'next/server';
import { getUserFromCookie } from '@/lib/api/auth';
import { withApiHardening } from '@/lib/api/hardening';
import { API_RATE_LIMITS } from '@/lib/api/rateLimitConfig';
import logger from '@/lib/logger';
import {
  estimateStrictReceive,
  parseSlippageTolerance,
  resolveAsset,
} from '@/lib/stellar/pathPayment';

const AMOUNT_PATTERN = /^\d+(\.\d{1,7})?$/;

function reject(message, code) {
  return NextResponse.json({ error: code, code, detail: message }, { status: 400 });
}

export async function POST(request) {
  return withApiHardening(request, {
    route: '/api/checkout/estimate-path',
    rateLimit: API_RATE_LIMITS['/api/checkout/estimate-path'],
    key: async (req) => {
      const user = await getUserFromCookie(req);
      return user?.walletAddress || user?.address || user?.id || null;
    },
  }, async () => {
    const user = await getUserFromCookie(request);
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    let body;
    try {
      body = await request.json();
    } catch {
      return reject('Malformed JSON body', 'invalid_body');
    }

    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return reject('Invalid request body', 'invalid_body');
    }

    const {
      destinationAsset,
      destinationAmount,
      sourceAsset = 'XLM',
      slippageTolerance,
    } = body;

    if (!destinationAsset || !destinationAmount) {
      return reject('destinationAsset and destinationAmount are required', 'missing_fields');
    }

    const amount = String(destinationAmount).trim();
    if (!AMOUNT_PATTERN.test(amount) || !(Number(amount) > 0)) {
      return reject('destinationAmount must be a positive decimal with at most 7 decimals', 'invalid_amount');
    }

    try {
      // Validate both codes against the registry. `resolveAsset` rejects
      // unknown codes and assets without a configured issuer.
      resolveAsset(sourceAsset);
      resolveAsset(destinationAsset);

      const slippage = parseSlippageTolerance(slippageTolerance);

      // Only whitelisted fields reach the upstream estimator.
      const quote = await estimateStrictReceive({
        sourceAsset,
        destinationAsset,
        destinationAmount: amount,
      });

      return NextResponse.json({
        sourceAmount: quote.sourceAmount,
        destinationAmount: quote.destinationAmount,
        path: quote.path,
        slippageTolerance: slippage,
      });
    } catch (error) {
      if (error.code === 'unsupported_asset' || error.code === 'invalid_slippage') {
        return reject(error.message, error.code);
      }

      logger.error({ err: error.message }, 'POST /api/checkout/estimate-path upstream failure');
      return NextResponse.json(
        { error: 'Path estimation service unavailable', code: 'upstream_error' },
        { status: 502 },
      );
    }
  });
}
