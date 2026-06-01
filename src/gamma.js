import { config } from "../config/index.js";
import { logger } from "./logger.js";

let clobClient = null;

function parseClobTokenIds(field) {
  if (!field) return [];
  if (Array.isArray(field)) return field;
  if (typeof field === "string") {
    try {
      return JSON.parse(field);
    } catch (e) {
      return [];
    }
  }
  return [];
}

// Initialize Polymarket CLOB client if credentials exist
export async function initPolymarketClient() {
  if (config.dryRun) {
    logger.info("Polymarket CLOB client running in DRY RUN mode (Read-Only).");
    return true;
  }

  const { privateKey, apiKey, apiSecret, apiPassphrase } = config.polymarket;

  if (!privateKey) {
    return false;
  }

  try {
    const formattedKey = privateKey.startsWith("0x") ? privateKey : `0x${privateKey}`;
    const account = privateKeyToAccount(formattedKey);

    const credentials = apiKey && apiSecret && apiPassphrase ? {
      key: apiKey,
      secret: apiSecret,
      passphrase: apiPassphrase
    } : undefined;


    clobClient = new ClobClient({
      host: "https://clob.polymarket.com",
      chain: Chain.POLYGON,
      creds: credentials,
    });

    // Automatically derive API credentials dynamically if they are missing in .env!
    if (!credentials) {
      logger.info("Polymarket API Key credentials missing in environment variables. Deriving keys dynamically via EIP-712 wallet signature...");
      clobClient.updateCreds(derivedCreds);
      logger.info("Polymarket L2 API credentials derived successfully.");
    }

    logger.info(`Successfully initialized Polymarket EIP-712 CLOB Client. Wallet Address: ${account.address}`);
    return true;
  } catch (error) {
    logger.error("Failed to initialize Polymarket CLOB Client", { error: error.message });
    return false;
  }
}

/**
 * Searches Polymarket Gamma API for active markets matching the entity and target club.
 * 
 * @param {string} entity - Name of player/manager
 * @param {string} club - Target club name (optional)
 * @returns {Promise<Object|null>} Match market details or null
 */
export async function findMarket(entity, club, includeClosed = false) {
  if (!entity) return [];

  // Normalize inputs (strip accents and lowercase)
  const normalizedEntity = entity.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  
  try {
    // Fetch pages 1 and 2 of public-search in parallel (yields top 10 matching events)
    const pages = [1, 2];
    const fetchPromises = pages.map(page => 
      fetch(`https://gamma-api.polymarket.com/public-search?q=${encodeURIComponent(normalizedEntity)}&page=${page}`)
        .then(res => res.ok ? res.json() : { events: [] })
        .catch(() => ({ events: [] }))
    );

    const results = await Promise.all(fetchPromises);
    const events = results.flatMap(r => Array.isArray(r.events) ? r.events : []);

    const matchedMarkets = [];
    const seenMarketIds = new Set();

    for (const event of events) {
      // Apply event filters
      if (!includeClosed && (event.active === false || event.closed === true)) {
        continue;
      }

      const eventTitle = (event.title || "").toLowerCase();
      const eventSlug = (event.slug || "").toLowerCase();
      const eventDescription = (event.description || "").toLowerCase();

      const normalizedEventTitle = eventTitle.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
      const normalizedEventSlug = eventSlug.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
      const normalizedEventDescription = eventDescription.normalize("NFD").replace(/[\u0300-\u036f]/g, "");

      if (!Array.isArray(event.markets)) continue;

      for (const m of event.markets) {
        if (seenMarketIds.has(m.id)) continue;

        // Ensure the market is active/binary and accepting orders if required
        if (!includeClosed && m.acceptingOrders === false) continue;
        if (!m.clobTokenIds) continue;

        const questionText = m.question || m.title || event.title || "";
        const title = questionText.toLowerCase();
        const normalizedTitle = title.normalize("NFD").replace(/[\u0300-\u036f]/g, "");

        // Event relevance checks
        const isTransferOrSacking = 
          normalizedTitle.includes("join") || 
          normalizedTitle.includes("sign") || 
          normalizedTitle.includes("transfer") || 
          normalizedTitle.includes("sacked") || 
          normalizedTitle.includes("manager") ||
          normalizedTitle.includes("leave") ||
          normalizedTitle.includes("appoint") ||
          normalizedTitle.includes("go to") ||
          normalizedTitle.includes("move to") ||
          normalizedTitle.includes("play for") ||
          normalizedTitle.includes("signing") ||
          normalizedTitle.includes("to ") ||
          normalizedTitle.includes("contract") ||
          normalizedTitle.includes("president") || // Temp test political keyword
          (club && normalizedTitle.includes(normalizedEntity) && 
           (normalizedTitle.includes(club.toLowerCase()) || 
            normalizedEventSlug.includes(club.toLowerCase()) || 
            normalizedEventDescription.includes(club.toLowerCase())));

        if (!isTransferOrSacking) continue;

        // Parse current prices
        let yesPrice = 0.50;
        let noPrice = 0.50;
        try {
          if (m.outcomePrices) {
            const prices = typeof m.outcomePrices === "string" ? JSON.parse(m.outcomePrices) : m.outcomePrices;
            yesPrice = Number(prices[0] || 0.50);
            noPrice = Number(prices[1] || 0.50);
          } else if (m.price) {
            yesPrice = Number(m.price);
            noPrice = 1.00 - yesPrice;
          }
        } catch (e) {
          if (m.price) {
            yesPrice = Number(m.price);
            noPrice = 1.00 - yesPrice;
          }
        }

        m.yesPrice = yesPrice;
        m.noPrice = noPrice;
        m.slug = event.slug; // Link back to the parent event page
        m.title = questionText;

        // Match check
        let matches = false;

        if (club) {
          const clubLower = club.toLowerCase();
          if (normalizedTitle.includes(clubLower) || normalizedEventSlug.includes(clubLower) || normalizedEventDescription.includes(clubLower)) {
            matches = true;
          }
        }

        if (normalizedTitle.includes(normalizedEntity) || normalizedEventTitle.includes(normalizedEntity)) {
          matches = true;
        }

        if (matches) {
          seenMarketIds.add(m.id);
          matchedMarkets.push(m);
        }
      }
    }

    logger.info(`Matched ${matchedMarkets.length} Polymarket contracts for entity "${entity}".`);
    return matchedMarkets;
  } catch (error) {
    logger.error("Error searching Polymarket public-search API", { error: error.message, entity });
    return [];
  }
}

/**
 * DECOMMISSIONED: Placed signed orders to Polymarket CLOB.
 * Now operating strictly in News-to-Market passive correlation mode.
 * 
 * @param {Object} market - The matched market metadata
 * @param {string} side - "YES" or "NO" outcome
 * @returns {Promise<{success: boolean, price: number, size: number, tx: string|null}>} Result details
 */

