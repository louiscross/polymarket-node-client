import assert from "node:assert/strict";
import crypto from "node:crypto";
import { describe, it } from "node:test";
import { buildClobAuthHeaders, fetchClobBalance, fetchOrderBook } from "../src/clobAuth.js";

describe("buildClobAuthHeaders", () => {
  it("computes deterministic L2 HMAC-SHA256 signatures", () => {
    const secretB64 = Buffer.from("super-secret-signing-key").toString("base64");
    const headers = buildClobAuthHeaders({
      apiKey: "key-123",
      apiSecret: secretB64,
      passphrase: "pass-456",
      method: "get",
      requestPath: "/mid/balance?username=0x1234567890abcdef1234567890abcdef12345678",
      timestampSec: 1700000000,
    });

    const expected = crypto
      .createHmac("sha256", Buffer.from(secretB64, "base64"))
      .update("1700000000GET/mid/balance?username=0x1234567890abcdef1234567890abcdef12345678")
      .digest("base64");

    assert.equal(Object.isFrozen(headers), true);
    assert.equal(headers["POLY-API-KEY"], "key-123");
    assert.equal(headers["POLY-API-TIMESTAMP"], "1700000000");
    assert.equal(headers["POLY-API-PASSPHRASE"], "pass-456");
    assert.equal(headers["POLY-API-SIGNATURE"], expected);
  });

  it("rejects missing credentials or invalid wallet addresses", async () => {
    assert.throws(
      () =>
        buildClobAuthHeaders({
          apiKey: "",
          apiSecret: "abc",
          passphrase: "def",
          method: "GET",
          requestPath: "/mid/balance",
        }),
      /Missing Polymarket CLOB credentials/
    );

    await assert.rejects(
      () =>
        fetchClobBalance({
          walletAddress: "not-a-wallet",
          apiKey: "ak",
          apiSecret: "c2VjcmV0",
          passphrase: "pw",
        }),
      /40-hex Ethereum address/
    );
  });
});

describe("fetchClobBalance and fetchOrderBook", () => {
  it("sends L2 auth headers to CLOB balance endpoint and parses balance", async () => {
    const secretB64 = Buffer.from("key-material").toString("base64");
    const walletHex = "1234567890abcdef1234567890abcdef12345678";
    const wallet = `0x${walletHex}`;
    let capturedUrl = "";
    let capturedHeaders = null;

    const mockFetch = async (url, init) => {
      capturedUrl = url;
      capturedHeaders = init.headers;
      return {
        ok: true,
        status: 200,
        json: async () => ({ balance: "142.50" }),
        text: async () => "",
      };
    };

    const result = await fetchClobBalance({
      walletAddress: `0x${walletHex.toUpperCase()}`,
      apiKey: "ak",
      apiSecret: secretB64,
      passphrase: "pw",
      fetchImpl: mockFetch,
    });

    assert.match(capturedUrl, new RegExp(`/mid/balance\\?username=${wallet}$`));
    assert.equal(capturedHeaders["POLY-API-KEY"], "ak");
    assert.equal(result.balance, 142.5);
  });

  it("sorts order book bids descending and asks ascending and handles empty books", async () => {
    const mockBook = async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        bids: [
          { price: "0.41", size: "100" },
          { price: "0.44", size: "50" },
        ],
        asks: [
          { price: "0.50", size: "80" },
          { price: "0.47", size: "40" },
        ],
      }),
    });

    const book = await fetchOrderBook("token-99", { fetchImpl: mockBook });
    assert.equal(book.bestBid, 0.44);
    assert.equal(book.bestAsk, 0.47);
    assert.equal(book.spread, 0.03);

    const emptyBook = await fetchOrderBook("token-empty", {
      fetchImpl: async () => ({ ok: true, status: 200, json: async () => ({ bids: [], asks: [] }) }),
    });
    assert.equal(emptyBook.bestBid, null);
    assert.equal(emptyBook.bestAsk, null);
    assert.equal(emptyBook.spread, null);
  });
});
