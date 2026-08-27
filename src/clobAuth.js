import crypto from "node:crypto";

export const DEFAULT_CLOB_URL = "https://clob.polymarket.com";
const DEFAULT_TIMEOUT_MS = 10_000;
const ETH_ADDRESS_RE = /^0x[a-fA-F0-9]{40}$/;

function decodeBase64Secret(secret) {
  if (typeof secret !== "string" || !secret.trim()) {
    throw new Error("apiSecret must be a non-empty base64 string.");
  }
  const normalized = secret.trim();
  const decoded = Buffer.from(normalized, "base64");
  if (decoded.length === 0) {
    throw new Error("apiSecret could not be decoded as base64.");
  }
  return decoded;
}

/**
 * Builds Polymarket CLOB L2 HMAC-SHA256 authentication headers using node:crypto.
 */
export function buildClobAuthHeaders({
  apiKey,
  apiSecret,
  passphrase,
  method,
  requestPath,
  body = "",
  timestampSec,
}) {
  if (!apiKey || !apiSecret || !passphrase) {
    throw new Error("Missing Polymarket CLOB credentials: apiKey, apiSecret, and passphrase are required.");
  }
  if (!method || !requestPath) {
    throw new Error("method and requestPath are required to sign a CLOB request.");
  }

  const ts =
    timestampSec !== undefined && timestampSec !== null
      ? String(timestampSec)
      : Math.floor(Date.now() / 1000).toString();
  const payloadToSign = `${ts}${String(method).toUpperCase()}${requestPath}${body}`;
  const keyBytes = decodeBase64Secret(apiSecret);
  const signature = crypto.createHmac("sha256", keyBytes).update(payloadToSign).digest("base64");

  return Object.freeze({
    "POLY-API-KEY": apiKey,
    "POLY-API-SIGNATURE": signature,
    "POLY-API-TIMESTAMP": ts,
    "POLY-API-PASSPHRASE": passphrase,
    "Content-Type": "application/json",
  });
}

/**
 * Reads an account's read-only CLOB collateral balance endpoint using L2 HMAC headers.
 */
export async function fetchClobBalance({
  walletAddress,
  apiKey = process.env.POLY_API_KEY,
  apiSecret = process.env.POLY_API_SECRET,
  passphrase = process.env.POLY_API_PASSPHRASE,
  baseUrl = DEFAULT_CLOB_URL,
  fetchImpl = globalThis.fetch,
  timeoutMs = DEFAULT_TIMEOUT_MS,
}) {
  if (typeof walletAddress !== "string" || !ETH_ADDRESS_RE.test(walletAddress.trim())) {
    throw new Error("walletAddress must be a valid 40-hex Ethereum address prefixed with 0x.");
  }

  const requestPath = `/mid/balance?username=${encodeURIComponent(walletAddress.trim().toLowerCase())}`;
  const headers = buildClobAuthHeaders({
    apiKey,
    apiSecret,
    passphrase,
    method: "GET",
    requestPath,
  });

  const response = await fetchImpl(`${baseUrl.replace(/\/$/, "")}${requestPath}`, {
    headers,
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!response.ok) {
    const text = await response.text();
    throw new Error(`CLOB balance request failed (${response.status}): ${text}`);
  }
  const payload = await response.json();
  const balance = Number(payload?.balance);
  return Object.freeze({
    balance: Number.isFinite(balance) ? balance : 0,
    raw: payload,
  });
}

/**
 * Fetches a public CLOB order book and returns bids/asks sorted by price.
 */
export async function fetchOrderBook(
  tokenId,
  {
    baseUrl = DEFAULT_CLOB_URL,
    fetchImpl = globalThis.fetch,
    timeoutMs = DEFAULT_TIMEOUT_MS,
  } = {}
) {
  if (!tokenId || typeof tokenId !== "string" || !tokenId.trim()) {
    throw new Error("tokenId is required to fetch a CLOB order book.");
  }
  const cleanId = tokenId.trim();
  const requestPath = `/book?token_id=${encodeURIComponent(cleanId)}`;
  const response = await fetchImpl(`${baseUrl.replace(/\/$/, "")}${requestPath}`, {
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!response.ok) {
    throw new Error(`CLOB order book request failed (${response.status})`);
  }
  const book = await response.json();
  const bids = Array.isArray(book?.bids) ? [...book.bids] : [];
  const asks = Array.isArray(book?.asks) ? [...book.asks] : [];
  bids.sort((a, b) => Number(b.price) - Number(a.price));
  asks.sort((a, b) => Number(a.price) - Number(b.price));

  const bestBid = bids.length > 0 && Number.isFinite(Number(bids[0].price)) ? Number(bids[0].price) : null;
  const bestAsk = asks.length > 0 && Number.isFinite(Number(asks[0].price)) ? Number(asks[0].price) : null;
  const spread =
    bestBid !== null && bestAsk !== null ? Number((bestAsk - bestBid).toFixed(4)) : null;

  return Object.freeze({
    tokenId: cleanId,
    bestBid,
    bestAsk,
    spread,
    bids: Object.freeze(bids),
    asks: Object.freeze(asks),
  });
}
