# polymarket-node-client

Dependency-free ESM Node.js client for Polymarket Gamma public market search, entity matching, and read-only CLOB L2 HMAC-SHA256 authentication.

These modules were extracted from a private Node.js monitoring backend, keeping public Gamma market search and read-only CLOB L2 signing/order-book helpers separate from downstream alerting and order routing.

## What is included

* `src/gamma.js`: `findMarkets`, `findMarket`, `searchGammaEvents`, `matchEntity`, `matchesCategory`, `normalizeText`, and `parseOutcomePrices`. Normalises accented characters, applies explicit `AbortSignal.timeout` bounds, rejects cross-category false positives, returns frozen market objects, and leaves missing outcome prices as `null` rather than guessing defaults.
* `src/clobAuth.js`: `buildClobAuthHeaders`, `fetchClobBalance`, and `fetchOrderBook` using Node's built-in `node:crypto` module for CLOB L2 HMAC-SHA256 request signing and public order-book sorting. No order submission endpoints are exposed here.
* `src/logger.js`: frozen structured logger with optional silent mode and injectable sinks.
* `src/index.d.ts`: TypeScript declarations for every exported symbol.

## Run

Requires Node.js 20 or newer with zero external npm dependencies.

```bash
node --test
```

Search public Gamma markets from the command line:

```bash
node examples/search_markets.js "UK election"
```

Sign a read-only CLOB balance lookup (requires `POLY_API_KEY`, `POLY_API_SECRET`, and `POLY_API_PASSPHRASE`):

```js
import { fetchClobBalance } from "polymarket-node-client";

const account = await fetchClobBalance({
  walletAddress: "0x0000000000000000000000000000000000000000",
});
console.log(account.balance);
```

Licensed under the MIT License (see [LICENSE](LICENSE)).
