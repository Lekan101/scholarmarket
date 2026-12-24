import { Asset, Operation } from '@stellar/stellar-sdk';
import {
  HORIZON_URL,
  SUPPORTED_ASSETS,
  getAssetIssuer,
} from '@/lib/config/chain';

export { SUPPORTED_ASSETS };

export const DEFAULT_SLIPPAGE = 0.01;
export const MAX_SLIPPAGE = 0.05;

export class UnsupportedAssetError extends Error {
  constructor(code) {
    super(`Unsupported or unconfigured asset: ${code || 'unknown'}`);
    this.name = 'UnsupportedAssetError';
    this.code = 'unsupported_asset';
    this.status = 400;
  }
}

class InvalidSlippageError extends Error {
  constructor(value) {
    super('Slippage tolerance must be between 0 and 0.05');
    this.name = 'InvalidSlippageError';
    this.code = 'invalid_slippage';
    this.status = 400;
    this.value = value;
  }
}

/**
 * Parse and bound a client-supplied slippage tolerance. Values are expressed
 * as a fraction (0.01 = 1%). Invalid values are rejected rather than silently
 * clamped so callers can return a clear validation error.
 */
export function parseSlippageTolerance(value) {
  if (value === undefined || value === null || value === '') {
    return DEFAULT_SLIPPAGE;
  }

  const parsed = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(parsed) || parsed < 0 || parsed > MAX_SLIPPAGE) {
    throw new InvalidSlippageError(value);
  }

  return parsed;
}

/**
 * Resolve an asset strictly from the registry in chain config. There is no
 * fallback to another asset's issuer: EURC, for example, must never be built
 * with the USDC issuer.
 */
export function resolveAsset(asset) {
  const code = typeof asset === 'string'
    ? asset.trim().toUpperCase()
    : asset?.code?.trim().toUpperCase();

  if (!SUPPORTED_ASSETS.includes(code)) {
    throw new UnsupportedAssetError(code);
  }

  const issuer = getAssetIssuer(code);
  if (code !== 'XLM' && !issuer) {
    throw new UnsupportedAssetError(code);
  }

  return {
    code,
    issuer,
    stellar: code === 'XLM' ? Asset.native() : new Asset(code, issuer),
  };
}

export async function estimateStrictReceive({
  destinationAsset,
  destinationAmount,
  sourceAsset = 'XLM',
  horizonUrl = HORIZON_URL,
  fetchImpl = fetch,
}) {
  const destination = resolveAsset(destinationAsset);
  const source = resolveAsset(sourceAsset);
  const params = new URLSearchParams({
    destination_amount: String(destinationAmount),
    source_assets: source.code === 'XLM' ? 'native' : `${source.code}:${source.issuer}`,
  });

  // Also request the destination asset explicitly so a bad registry entry
  // cannot silently produce a quote for a different asset.
  if (destination.code === 'XLM') {
    params.set('destination_asset_type', 'native');
  } else {
    params.set('destination_asset_type', 'credit_alphanum4');
    params.set('destination_asset_code', destination.code);
    params.set('destination_asset_issuer', destination.issuer);
  }

  const response = await fetchImpl(`${horizonUrl}/paths/strict-receive?${params}`);
  if (!response.ok) {
    const error = new Error(`Path estimate failed (${response.status})`);
    error.code = 'upstream_error';
    error.status = 502;
    throw error;
  }

  const record = (await response.json())._embedded?.records?.[0];
  if (!record) {
    const error = new Error('No Stellar path found for the requested asset pair');
    error.code = 'upstream_error';
    error.status = 502;
    throw error;
  }

  return {
    sourceAmount: record.source_amount,
    destinationAmount: String(destinationAmount),
    path: record.path || [],
    source,
    destination,
  };
}

export function buildStrictReceiveOperation({
  buyerAddress,
  destinationAddress,
  quote,
  slippage = DEFAULT_SLIPPAGE,
}) {
  const boundedSlippage = parseSlippageTolerance(slippage);
  const max = (
    Number(quote.sourceAmount) * (1 + boundedSlippage)
  ).toFixed(7);

  return Operation.pathPaymentStrictReceive({
    sendAsset: quote.source.stellar,
    sendMax: max,
    destination: destinationAddress || buyerAddress,
    destAsset: quote.destination.stellar,
    destAmount: quote.destinationAmount,
    path: quote.path.map((asset) => asset.asset_type === 'native'
      ? Asset.native()
      : new Asset(asset.asset_code, asset.asset_issuer)),
  });
}
