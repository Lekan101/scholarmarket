# Mobile navigation, indexing, and private downloads

## Mobile navigation (#83)

The root layout renders five mobile destinations: Home, Explore, Saved, My
Learning, and Profile. Navbar opens a sliding drawer with the connected account,
network, balance, and quick links. The shared Modal uses BottomSheet: below 640px
it docks to the viewport bottom; desktop dialogs stay centered. CartDrawer uses
the same sheet on mobile and a side panel on desktop. Checkout, receipts, wallet
connection, comparison, reporting, and material editing use the shared dialog as
well; nested dialogs trap focus only in the top sheet. Marketplace filters have
a dedicated mobile sheet.

Dialogs lock body scrolling, trap keyboard focus, restore the trigger on close,
and support Escape, backdrop dismissal, and a directional swipe on the handle.
The handle keeps content scrolling separate from dismissal. CSS accounts for
safe-area insets, software keyboard font zoom, 48px touch controls, and reduced
motion. Sheet and drawer examples are available in the shared UI Storybook.

## Soroban indexer (#84)

Run `npm run migrate` and configure MongoDB, Redis, the Stellar RPC URL, both
contract IDs, and `INDEXER_SECRET`. `npm run indexer:stellar` runs continuously;
`npm run indexer:stellar -- once` runs one batch. Full pages drain immediately;
once caught up the worker polls every two seconds and retries due dead letters.
This targets the issue's five-second ingestion window; actual latency depends on
RPC availability, database latency, and event volume and needs deployment monitoring.

The daemon and authenticated `/api/indexer` batches share a renewable Redis lock.
They should not run concurrently. The daemon stops if its lock is lost, and stops
polling on SIGINT/SIGTERM before releasing its lock. Keep the worker under a
process supervisor. The HTTP endpoint fails closed when its secret is unset.

`INDEXER_START_LEDGER` bootstraps a new installation or a deliberate backfill. If
unset, it starts at the latest ledger. Existing `sync_state` cursors take
precedence. RPC cursor pagination follows [Stellar's getEvents contract](https://developers.stellar.org/docs/data/apis/rpc/api-reference/methods/getEvents).
If the saved cursor is older than RPC retention, use an archival event source or
restore a checkpoint within retention; the worker reports RPC errors without
silently skipping history.

Topics use XDR-encoded symbols and filter by configured contract IDs. Parsers
cover material registration, both purchase event variants, refunds, license grants,
seat assignment (the deployed contract's license grant), and entitlement revocation.
Compatibility names `MaterialRegistered`, `MaterialPurchased`, and `LicenseGranted`
are also supported. Failed contract calls never grant access.

Successful events have an `appliedAt` marker. Partial writes remain replayable.
Purchases and entitlements use existing canonical keys; transaction records use
transaction hash plus purchase ID so dual purchase events do not duplicate them.
Receipts use deterministic outbox deduplication keys. Creator balances are derived
from settled purchase amounts using MongoDB decimal arithmetic and recomputed on
refund. The amounts remain in contract base units and are grouped by asset.

Failures are durably stored in `dead_letter_events` before advancing the cursor.
Retries decode the original RPC event and use capped exponential backoff. After
`INDEXER_MAX_RETRIES` automatic retries, the record stays `failed` for operator
review; `node scripts/reprocess-deadletter.mjs` can retry it explicitly. Run the
new migration to add the retry and creator-summary indexes and replace the
transaction-hash-only purchase index with a compound identity index, allowing
several materials to be bought in one transaction. The down migration removes
the new indexes and deliberately does not reinstate the incompatible old unique
hash constraint after batched purchases have been ingested.

## Private downloads (#85)

Configure `PINATA_JWT`, `PINATA_GATEWAY`, and a `DOWNLOAD_SIGNING_SECRET` of at
least 32 characters (or a sufficiently long `JWT_SECRET`). The Pinata account
must support [private storage](https://pinata.cloud/blog/how-to-use-private-ipfs/).
New documents, direct uploads, retries, and revisions use private storage.
Thumbnails and catalog metadata remain public; metadata omits document references.
Direct-upload finalization checks the signed upload ID against provider metadata.
The server records each private file's uploader in `private_files`, independently
of the material document, so creating a material with someone else's CID cannot
grant access to that file.

`GET /api/download/{id}` authenticates the session, resolves the requested revision,
verifies its file ownership and quarantine state, then checks creator ownership,
a free public resource, or the buyer's DB/on-chain entitlement. It returns a
relative `downloadUrl` with an HS256 token expiring after exactly 300 seconds.
The token binds the material, revision selector, user ID, and wallet. The response
also exposes `fileUrl` for legacy clients; it is the same protected application
URL. Public catalog and revision responses strip protected file references.

Redeeming the link requires the same authenticated user and wallet and rechecks
entitlement, so revocation takes effect even before token expiry. The server
proxies a short-lived private Pinata access link without redirecting or exposing
it to clients. Responses use private/no-store caching, attachment disposition,
no-referrer, and nosniff. Where a SHA-256 checksum is stored for the selected
file, integrity is checked before releasing any bytes; this path buffers at most
the configured upload limit. Download audit records include timestamp, actor, material,
status, and a keyed IP hash; raw IP addresses and tokens are not recorded.

Existing download, deliver, and download-stream routes use the same authorization
and private storage boundary. The stream route remains a direct authenticated
stream. Free public resources and creators retain access; missing or failed
entitlement checks cannot grant paid downloads.

Previously public IPFS content cannot be made secret retroactively. Existing
materials and revisions require new protected uploads and their corresponding
`private_files` ownership records before this endpoint will serve them; it returns
503 for unmigrated storage. Removing public pins cannot remove copies retained
by other IPFS peers. Do not mark a legacy public CID as private merely to enable
this endpoint. Review and replace legacy public metadata and cached catalog
responses as part of deployment. A live Pinata/RPC smoke test and real iOS/Android
layout checks remain necessary before claiming the production acceptance criteria.
