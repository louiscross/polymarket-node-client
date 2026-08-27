import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  findMarket,
  findMarkets,
  matchEntity,
  normalizeText,
  parseOutcomePrices,
} from "../src/gamma.js";

function jsonResponse(body, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
    text: async () => JSON.stringify(body),
  };
}

describe("normalizeText and parseOutcomePrices", () => {
  it("strips diacritics and collapses whitespace", () => {
    assert.equal(normalizeText("  José   Mourinho  "), "jose mourinho");
    assert.equal(normalizeText(null), "");
  });

  it("parses string, array, scalar, and missing outcome prices without inventing 50/50", () => {
    assert.deepEqual(parseOutcomePrices({ outcomePrices: '["0.28", "0.72"]' }), {
      yesPrice: 0.28,
      noPrice: 0.72,
    });
    assert.deepEqual(parseOutcomePrices({ outcomePrices: [0.65, 0.35] }), {
      yesPrice: 0.65,
      noPrice: 0.35,
    });
    assert.deepEqual(parseOutcomePrices({ price: 0.42 }), {
      yesPrice: 0.42,
      noPrice: 0.58,
    });
    assert.deepEqual(parseOutcomePrices({}), { yesPrice: null, noPrice: null });
    assert.deepEqual(parseOutcomePrices({ outcomePrices: "{bad json" }), {
      yesPrice: null,
      noPrice: null,
    });
  });
});

describe("matchEntity", () => {
  it("matches full names, accented surnames, and topic keywords", () => {
    assert.equal(matchEntity("Will Viktor Gyökeres join Arsenal?", "", "Viktor Gyokeres"), true);
    assert.equal(matchEntity("Will Gyokeres score this weekend?", "", "Viktor Gyokeres"), true);
    assert.equal(matchEntity("London temperature above 25C?", "", "weather"), true);
    assert.equal(matchEntity("Bank of England interest rate cut in June?", "", "economics"), true);
    assert.equal(matchEntity("Fed interest rate cut in June?", "", "weather"), false);
  });
});

describe("findMarkets and findMarket", () => {
  it("deduplicates events across query and context, freezes contracts, and respects includeClosed", async () => {
    const samplePayload = {
      events: [
        {
          id: "ev-1",
          slug: "uk-election-next-pm",
          title: "Next UK Prime Minister election",
          active: true,
          closed: false,
          tags: [{ slug: "politics" }],
          markets: [
            {
              id: "m-1",
              question: "Will Nigel Farage become UK Prime Minister?",
              outcomePrices: '["0.28", "0.72"]',
              volume: "125000",
              liquidity: "18000",
            },
          ],
        },
        {
          id: "ev-closed",
          slug: "old-market",
          title: "Closed market for Farage",
          active: false,
          closed: true,
          tags: [{ slug: "politics" }],
          markets: [{ id: "m-2", question: "Will Nigel Farage win Seat X?", price: 0.5 }],
        },
      ],
    };

    const seenUrls = [];
    const mockFetch = async (url) => {
      seenUrls.push(url);
      return jsonResponse(samplePayload);
    };

    const openOnly = await findMarkets({
      query: "Nigel Farage",
      category: "politics",
      fetchImpl: mockFetch,
    });
    assert.equal(seenUrls.length, 1);
    assert.equal(openOnly.length, 1);
    assert.equal(Object.isFrozen(openOnly), true);
    assert.equal(Object.isFrozen(openOnly[0]), true);
    assert.equal(openOnly[0].id, "m-1");
    assert.equal(openOnly[0].yesPrice, 0.28);
    assert.equal(openOnly[0].noPrice, 0.72);
    assert.equal(openOnly[0].volume, 125000);

    const withClosed = await findMarket("Nigel Farage", "", true, "politics", {
      fetchImpl: mockFetch,
    });
    assert.equal(withClosed.length, 2);
  });

  it("filters out political contracts when category is sports", async () => {
    const samplePayload = {
      events: [
        {
          id: "ev-pol",
          slug: "governor-race",
          title: "State Governor Election",
          active: true,
          closed: false,
          tags: [{ slug: "politics" }],
          markets: [{ id: "m-pol", question: "Will Bukayo Saka win governor election?", price: 0.01 }],
        },
      ],
    };

    const results = await findMarkets({
      query: "Bukayo Saka",
      context: "Arsenal",
      category: "sports",
      fetchImpl: async () => jsonResponse(samplePayload),
    });
    assert.deepEqual(results, []);
  });

  it("returns empty array cleanly on HTTP errors or blank input", async () => {
    assert.deepEqual(await findMarkets({ query: "   " }), []);
    const onError = await findMarkets({
      query: "Bitcoin",
      fetchImpl: async () => jsonResponse({ error: "rate limited" }, 429),
    });
    assert.deepEqual(onError, []);
  });
});
