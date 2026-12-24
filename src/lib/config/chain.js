import { Networks } from '@stellar/stellar-sdk';

const STELLAR_NETWORK = process.env.NEXT_PUBLIC_STELLAR_NETWORK ?? 'TESTNET';
export const NETWORK_PASSPHRASE =
  STELLAR_NETWORK === 'PUBLIC' ? Networks.PUBLIC : Networks.TESTNET;

const NETWORK_ISSUER_KEY = STELLAR_NETWORK === 'PUBLIC' ? 'mainnet' : 'testnet';

export const STELLAR_RPC_URL =
  process.env.NEXT_PUBLIC_STELLAR_RPC_URL || process.env.STELLAR_RPC_URL ||
  'https://soroban-testnet.stellar.org';

export const HORIZON_URL =
  process.env.NEXT_PUBLIC_HORIZON_URL ||
  (STELLAR_NETWORK === 'PUBLIC'
    ? 'https://horizon.stellar.org'
    : 'https://horizon-testnet.stellar.org');

export const EXPLORER_URL =
  process.env.NEXT_PUBLIC_EXPLORER_URL ||
  (STELLAR_NETWORK === 'PUBLIC'
    ? 'https://stellar.expert/explorer/public'
    : 'https://stellar.expert/explorer/testnet');

export const MATERIAL_REGISTRY_CONTRACT_ID =
  process.env.NEXT_PUBLIC_MATERIAL_REGISTRY_CONTRACT_ID ?? '';

export const PURCHASE_MANAGER_CONTRACT_ID =
  process.env.NEXT_PUBLIC_PURCHASE_MANAGER_CONTRACT_ID ?? '';

export const SOROBAN_CONTRACT_ID =
  process.env.NEXT_PUBLIC_SOROBAN_CONTRACT_ID ?? '';

export const ACCEPTED_ASSET = process.env.NEXT_PUBLIC_ACCEPTED_ASSET ?? 'USDC';

export const NATIVE_ASSET = 'XLM';

/**
 * Canonical issuer addresses for the assets supported by the checkout flow.
 * These are the only hard-coded issuer values in the application; all asset
 * resolution goes through {@link getAssetIssuer} so env overrides and network
 * selection are applied consistently.
 */
export const KNOWN_ISSUERS = Object.freeze({
  USDC: Object.freeze({
    testnet: 'GBBD47IF6LWK7P7MDEVSCWRZDPOVPOFWLYERWFBN4JSE3OUQTISLV5EX',
    mainnet: 'GA5ZSEJYB37JDD5G3LYVYF77RD7QFGHSXPJNKXJFUMIVYQ33HE6IGM4Y',
  }),
  EURC: Object.freeze({
    testnet: 'GB3Q6QDZYTHWT7E5PVS3W7FUT5GVAFC5KSZFFLPU25GO7VTC3NM2ZTVO',
    mainnet: 'GDHU6WRG4IEQXM5NZ4BMPKOXHW76MZM4Y2IEMFDVXBSDP6SJY4ITNPP2',
  }),
});

const ASSET_ISSUER_ENV = Object.freeze({
  USDC: 'NEXT_PUBLIC_USDC_ISSUER',
  EURC: 'NEXT_PUBLIC_EURC_ISSUER',
});

export const SUPPORTED_ASSETS = Object.freeze([NATIVE_ASSET, 'USDC', 'EURC']);

export function isSupportedAsset(assetCode) {
  const code = typeof assetCode === 'string'
    ? assetCode.trim().toUpperCase()
    : assetCode?.code?.trim().toUpperCase();
  return SUPPORTED_ASSETS.includes(code);
}

/**
 * Resolve a registered asset's issuer. Native XLM has no issuer. Unknown
 * codes and configured-but-unregistered assets return `null` so callers can
 * reject them explicitly instead of silently falling back to another asset's
 * issuer.
 */
export function getAssetIssuer(assetCode) {
  const code = typeof assetCode === 'string'
    ? assetCode.trim().toUpperCase()
    : assetCode?.code?.trim().toUpperCase();

  if (!code || code === NATIVE_ASSET || !SUPPORTED_ASSETS.includes(code)) {
    return null;
  }

  return process.env[ASSET_ISSUER_ENV[code]]
    || KNOWN_ISSUERS[code]?.[NETWORK_ISSUER_KEY]
    || null;
}

export const IPFS_GATEWAY_URL =
  process.env.NEXT_PUBLIC_GATEWAY_URL || 'https://gateway.pinata.cloud';

export const isMainnet = STELLAR_NETWORK === 'PUBLIC';

export function getExplorerTxUrl(txHash) {
  return `${EXPLORER_URL}/tx/${txHash}`;
}

export function getExplorerAccountUrl(address) {
  return `${EXPLORER_URL}/account/${address}`;
}

export function getNetworkName(passphrase) {
  if (passphrase === Networks.PUBLIC) return 'Mainnet';
  if (passphrase === Networks.TESTNET) return 'Testnet';
  return 'Unknown';
}

export function getIpfsUrl(cid) {
  if (!cid) return '';
  if (cid.startsWith('http')) return cid;
  return `${IPFS_GATEWAY_URL}/ipfs/${cid}`;
}
