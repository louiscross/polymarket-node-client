import { findMarkets } from "../src/index.js";

const query = process.argv.slice(2).join(" ").trim() || "Bank of England";

const markets = await findMarkets({ query, includeClosed: false, category: "all" });
if (markets.length === 0) {
  console.log(`No active Polymarket contracts matched "${query}".`);
} else {
  for (const market of markets.slice(0, 10)) {
    const yes = market.yesPrice !== null ? market.yesPrice.toFixed(2) : "n/a";
    const no = market.noPrice !== null ? market.noPrice.toFixed(2) : "n/a";
    console.log(`${market.title} | YES ${yes} | NO ${no} | ${market.slug}`);
  }
}
