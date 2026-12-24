import { pinata } from "@/lib/pinata";

// Never redirect a client to this URL: the app proxies it behind its own session check.
export async function privateFileUrl(cid) {
  if (typeof cid !== "string" || !/^[a-zA-Z0-9]{20,128}$/.test(cid)) throw new Error("Invalid private file reference");
  const link = await pinata.gateways.private.createAccessLink({ cid, expires: 30 });
  const configured = process.env.PINATA_GATEWAY || process.env.NEXT_PUBLIC_GATEWAY_URL;
  if (!configured) throw new Error("Private Pinata gateway is not configured");
  const gateway = new URL(configured.startsWith("https://") ? configured : `https://${configured}`);
  const url = new URL(link);
  if (url.protocol !== "https:" || url.host !== gateway.host || url.username || url.password) throw new Error("Unexpected private gateway URL");
  return url.href;
}
