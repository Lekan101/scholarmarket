import { Horizon } from '@stellar/stellar-sdk';
import { HORIZON_URL, getAssetIssuer, isMainnet } from '../config/chain.js';
import logger from '../logger.js';

// Primary URL from config; fallback list ordered by preference.
const PRIMARY_URL = HORIZON_URL;

const FALLBACK_URLS = isMainnet
  ? [
      'https://horizon.stellar.org',
      'https://horizon.stellar.lobstr.co',
    ]
  : [
      'https://horizon-testnet.stellar.org',
    ];

// Gather any extra endpoints defined in env (space or comma separated).
const EXTRA_FALLBACKS = (process.env.STELLAR_HORIZON_FALLBACKS || '')
  .split(/[\s,]+/)
  .map((u) => u.trim())
  .filter(Boolean);

const ALL_ENDPOINTS = [
  PRIMARY_URL,
  ...EXTRA_FALLBACKS,
  ...FALLBACK_URLS,
].filter((url, idx, arr) => url && arr.indexOf(url) === idx);

const DEFAULT_TIMEOUT_MS = Number(process.env.STELLAR_HORIZON_TIMEOUT_MS || 8000);
const DEFAULT_RETRIES = Number(process.env.STELLAR_HORIZON_RETRIES || 2);

function buildServer(url) {
  return new Horizon.Server(url, { allowHttp: url.startsWith('http://') });
}

function isTransientError(error) {
  const status = error?.response?.status ?? error?.status;
  if (status === 429 || status === 503 || status === 502 || status === 504) return true;
  const code = error?.code || '';
  if (code === 'ECONNRESET' || code === 'ECONNREFUSED' || code === 'ETIMEDOUT') return true;
  const message = String(error?.message || '').toLowerCase();
  return message.includes('timeout') || message.includes('network') || message.includes('socket');
}

async function withTimeout(promise, ms, label) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`Horizon request timed out (${ms}ms) for ${label}`)), ms);
  });
  try {
    return await Promise.race([promise, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Execute `fn(server)` against each endpoint in order, switching to the next
 * node on connection or timeout errors. Logs each failover so operators can
 * triage node health from the dashboard alerts.
 *
 * @param {(server: Horizon.Server) => Promise<T>} fn
 * @param {{ timeoutMs?: number, retries?: number }} [opts]
 * @returns {Promise<T>}
 */
export async function withFailover(fn, { timeoutMs = DEFAULT_TIMEOUT_MS, retries = DEFAULT_RETRIES } = {}) {
  const errors = [];

  for (let attempt = 0; attempt <= retries; attempt++) {
    const url = ALL_ENDPOINTS[attempt % ALL_ENDPOINTS.length];
    const server = buildServer(url);

    try {
      const result = await withTimeout(fn(server), timeoutMs, url);

      if (attempt > 0) {
        logger.info({ failoverUrl: url, attempt }, 'Horizon failover succeeded');
      }
      return result;
    } catch (err) {
      errors.push({ url, message: err.message });

      if (!isTransientError(err)) {
        logger.warn({ url, err: err.message }, 'Horizon non-transient error — not failing over');
        throw err;
      }

      logger.warn(
        { primaryUrl: ALL_ENDPOINTS[0], failoverUrl: url, attempt, err: err.message },
        'Horizon connection drop detected — switching to next node'
      );
    }
  }

  const summary = errors.map((e) => `${e.url}: ${e.message}`).join(' | ');
  throw new Error(`All Horizon endpoints failed after ${retries + 1} attempts. Errors: ${summary}`);
}

/**
 * Convenience wrapper: load a Stellar account with failover support.
 *
 * @param {string} publicKey
 * @returns {Promise<Horizon.AccountResponse>}
 */
export async function loadAccount(publicKey) {
  return withFailover((server) => server.loadAccount(publicKey));
}

/**
 * Submit a signed transaction with failover support.
 *
 * @param {import('@stellar/stellar-sdk').Transaction} transaction
 * @returns {Promise<Horizon.HorizonApi.SubmitTransactionResponse>}
 */
export async function submitTransaction(transaction) {
  return withFailover((server) => server.submitTransaction(transaction));
}

/**
 * Fetch fee statistics from the primary Horizon endpoint.
 * Used by surge pricing detection (issue #385).
 *
 * @returns {Promise<Horizon.HorizonApi.FeeStatsResponse>}
 */
export async function fetchFeeStats() {
  return withFailover((server) => server.feeStats());
}

/**
 * Return the list of all configured Horizon endpoints (primary + fallbacks)
 * for diagnostics / health checks.
 */
export function getConfiguredEndpoints() {
  return [...ALL_ENDPOINTS];
}

/**
 * Fetch a transaction by hash, including its memo, with failover support.
 * Used by checkout verification to correlate a payment with its intent.
 *
 * @param {string} hash
 */
export async function getTransaction(hash) {
  return withFailover((server) => server.transactions().transaction(hash).call());
}

/**
 * Fetch current network fee statistics from Horizon endpoint /fee_stats.
 * @returns {Promise<Object>} Fee statistics object
 */
export async function getFeeStats() {
  try {
    const response = await fetch(`${HORIZON_URL}/fee_stats`, {
      headers: {
        "Content-Type": "application/json",
      },
    });

    if (!response.ok) {
      throw new Error(`Failed to fetch fee stats: ${response.statusText}`);
    }

    const data = await response.json();
    return data;
  } catch (error) {
    console.error("Error fetching Stellar fee stats:", error);
    // Fallback to minimal defaults in case of error
    return {
      fee_charged: {
        min: "100",
        p10: "100",
        p20: "100",
        p30: "100",
        p40: "100",
        p50: "100",
        p60: "100",
        p70: "100",
        p80: "100",
        p90: "100",
        p95: "100",
        p99: "100",
        max: "100",
      },
    };
  }
}

/**
 * Calculate optimal base fee rates based on network congestion.
 * @param {Object} feeStats - The fee statistics object from getFeeStats
 * @returns {Object} Optimal fee rates { low, medium, high } in stroops
 */
export function calculateOptimalFees(feeStats) {
  const p10 = parseInt(feeStats.fee_charged?.p10 || "100", 10);
  const p50 = parseInt(feeStats.fee_charged?.p50 || "100", 10);
  const p95 = parseInt(feeStats.fee_charged?.p95 || "100", 10);

  return {
    low: String(Math.max(100, p10)),
    medium: String(Math.max(100, p50)),
    high: String(Math.max(100, p95)),
  };
}

/**
 * Get the dynamic optimal fee for a given priority tier.
 * @param {'low' | 'medium' | 'high'} tier - Priority tier
 * @returns {Promise<string>} Base fee string in stroops
 */
export async function getDynamicBaseFee(tier = 'medium') {
  const feeStats = await getFeeStats();
  const optimalFees = calculateOptimalFees(feeStats);
  
  return optimalFees[tier] || optimalFees.medium;
}

/**
 * Check whether an account holds an active trustline for the specified asset.
 * Returns { hasTrustline, balance?, issuer? } on success.
 *
 * @param {string} publicKey  – Stellar G… address
 * @param {string} assetCode  – e.g. 'USDC'
 * @param {string} [issuerAddress] – asset issuer; resolved from env if omitted
 * @returns {Promise<{ hasTrustline: boolean, balance?: string, issuer?: string }>}
 */
export async function checkBuyerTrustline(publicKey, assetCode, issuerAddress) {
  const issuer = issuerAddress || getAssetIssuer(assetCode);

  const account = await loadAccount(publicKey);
  const trustline = account.balances.find(
    (b) => b.asset_type !== 'native' && b.asset_code === assetCode && b.asset_issuer === issuer,
  );

  if (!trustline) {
    logger.info(
      { publicKey, assetCode, issuer },
      'Buyer missing trustline for asset'
    );
    return {
      hasTrustline: false,
      issuer,
      instructions: {
        message: `Your wallet does not have an active trustline for ${assetCode}.`,
        steps: [
          `Use the Stellar Laboratory or your wallet to establish a trustline for ${assetCode} issued by ${issuer}.`,
          'Or run the following in the Stellar CLI:',
          `  stellar-cli asset add-Trust ${issuer}:${assetCode}`,
          `Trustline URL: ${isMainnet
            ? 'https://accountviewer.stellar.org/'
            : 'https://laboratory.stellar.org/'}`,
        ],
      },
    };
  }

  return { hasTrustline: true, balance: trustline.balance, issuer };
}

/**
 * Build an unsigned changeTrust transaction XDR that establishes (or removes)
 * a trustline for `assetCode` on the buyer's account.  The caller signs the
 * returned XDR with the wallet kit and submits it via useStellarTransaction.
 *
 * A limit of "922337203685.4775807" (the Stellar SDK MAX_INT64 string) means
 * "accept as much as the network allows", which is the conventional default for
 * new trustlines.  Pass `limit = "0"` to remove an existing trustline.
 *
 * @param {string} publicKey        – Stellar G… address of the trustline owner
 * @param {string} assetCode        – e.g. 'USDC'
 * @param {string} [issuerAddress]  – issuer G… address; falls back to env / known issuers
 * @param {string} [limit]          – trustline limit string; defaults to max
 * @returns {Promise<{ unsignedXdr: string, issuer: string, networkPassphrase: string }>}
 */
export async function buildChangeTrustXdr(publicKey, assetCode, issuerAddress, limit) {
  // Import lazily so this module stays usable in server contexts where the SDK
  // heavy-lifters (TransactionBuilder, Operation) are only needed occasionally.
  const { TransactionBuilder, Operation, Asset } = await import('@stellar/stellar-sdk');
  const { NETWORK_PASSPHRASE } = await import('../config/chain.js');

  const resolvedIssuer = issuerAddress || getAssetIssuer(assetCode);

  const resolvedLimit = limit ?? '922337203685.4775807';

  const account = await loadAccount(publicKey);
  const { feeStroops } = await (await import('./checkoutService.js')).calculateDynamicFee();

  const asset = new Asset(assetCode, resolvedIssuer);

  const tx = new TransactionBuilder(account, {
    fee: String(feeStroops),
    networkPassphrase: NETWORK_PASSPHRASE,
  })
    .addOperation(Operation.changeTrust({ asset, limit: resolvedLimit }))
    .setTimeout(300)
    .build();

  return {
    unsignedXdr: tx.toXDR(),
    issuer: resolvedIssuer,
    networkPassphrase: NETWORK_PASSPHRASE,
  };
}
