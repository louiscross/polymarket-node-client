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
export async function findMarket(entity, club) {
  if (!entity) return null;

  // Normalize inputs (strip accents and lowercase)
  const normalizedEntity = entity.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  
  const searchUrl = new URL("https://gamma-api.polymarket.com/markets");
  searchUrl.searchParams.set("active", "true");
  searchUrl.searchParams.set("closed", "false");
  searchUrl.searchParams.set("limit", "10");
  searchUrl.searchParams.set("query", normalizedEntity);

  try {
    const response = await fetch(searchUrl);
    if (!response.ok) {
      throw new Error(`Gamma Search HTTP ${response.status}`);
    }

    const markets = await response.json();
    if (!Array.isArray(markets) || markets.length === 0) {
      logger.info(`No active Polymarket contracts found for entity "${entity}".`);
      return null;
    }

    // Scan search matches for relevant keywords
    for (const m of markets) {
      const questionText = m.question || m.title || "";
      const title = questionText.toLowerCase();
      const slug = (m.slug || "").toLowerCase();
      const description = (m.description || "").toLowerCase();

      // Ensure the market is binary or has clear outcomes
      if (!m.clobTokenIds) continue;

      // Event relevance checks
      const isTransferOrSacking = 
        title.includes("join") || 
        title.includes("sign") || 
        title.includes("transfer") || 
        title.includes("sacked") || 
        title.includes("manager") ||
        title.includes("leave") ||
        title.includes("appoint") ||
        title.includes("go to") ||
        title.includes("move to") ||
        title.includes("play for") ||
        title.includes("signing") ||
        title.includes("to ") ||
        (club && title.includes(normalizedEntity) && (title.includes(club.toLowerCase()) || slug.includes(club.toLowerCase()) || description.includes(club.toLowerCase())));

      if (!isTransferOrSacking) continue;

      // If club is specified, try to find a match including the club
      if (club) {
        const clubLower = club.toLowerCase();
        if (title.includes(clubLower) || slug.includes(clubLower) || description.includes(clubLower)) {
          logger.info(`Matched Polymarket Contract: "${questionText}" (ID: ${m.id})`);
          return m;
        }
      }

      // Fallback matching on entity name alone in the title
      if (title.includes(normalizedEntity)) {
        logger.info(`Matched Polymarket Contract by entity name: "${questionText}" (ID: ${m.id})`);
        return m;
      }
    }

    return null;
  } catch (error) {
    logger.error("Error querying Polymarket Gamma API", { error: error.message, entity });
    return null;
  }
}

/**
 * Submits a signed order to Polymarket CLOB. Supports Dry-Run simulation.
 * 
 * @param {Object} market - The matched market metadata
 * @param {string} side - "YES" or "NO" outcome
 * @returns {Promise<{success: boolean, price: number, size: number, tx: string|null}>} Result details
 */
