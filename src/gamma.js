import { logger } from "./logger.js";

export const DEFAULT_GAMMA_URL = "https://gamma-api.polymarket.com";
const DEFAULT_TIMEOUT_MS = 10_000;

const TOPIC_KEYWORDS = Object.freeze({
  weather: ["weather", "precipitation", "temperature", "rain", "snow", "storm", "wind", "celsius"],
  politics: ["election", "president", "prime minister", "senate", "parliament", "governor", "vote"],
  economics: ["inflation", "cpi", "interest rate", "gdp", "central bank", "bank of england", "fed"],
});

const POLITICS_TAGS = new Set(["politics", "elections", "election", "global-elections", "uk-politics"]);
const SPORTS_TAGS = new Set(["sports", "soccer", "football", "golf", "nfl", "nba", "tennis"]);
const WEATHER_TAGS = new Set(["weather", "climate", "science"]);

/**
 * Strips accents, folds to lowercase, and collapses repeated whitespace.
 */
export function normalizeText(value) {
  if (typeof value !== "string") return "";
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Parses outcome prices safely without fabricating defaults when absent.
 */
export function parseOutcomePrices(market) {
  if (!market || typeof market !== "object") {
    return Object.freeze({ yesPrice: null, noPrice: null });
  }
  try {
    const raw =
      typeof market.outcomePrices === "string"
        ? JSON.parse(market.outcomePrices)
        : market.outcomePrices;
    if (Array.isArray(raw) && raw.length >= 2) {
      const yes = Number(raw[0]);
      const no = Number(raw[1]);
      if (Number.isFinite(yes) && Number.isFinite(no)) {
        return Object.freeze({ yesPrice: yes, noPrice: no });
      }
    }
  } catch {
    // Fall through to scalar market.price if outcomePrices JSON is malformed.
  }

  if (market.price !== undefined && market.price !== null) {
    const yes = Number(market.price);
    if (Number.isFinite(yes)) {
      return Object.freeze({ yesPrice: yes, noPrice: Number((1 - yes).toFixed(4)) });
    }
  }
  return Object.freeze({ yesPrice: null, noPrice: null });
}

/**
 * Checks whether a normalized contract title/event title matches a query or topic.
 */
export function matchEntity(title, eventTitle, entity) {
  const normalizedEntity = normalizeText(entity);
  if (!normalizedEntity) return false;

  const titleNorm = normalizeText(title);
  const eventNorm = normalizeText(eventTitle);

  const topicWords = TOPIC_KEYWORDS[normalizedEntity];
  if (topicWords) {
    return topicWords.some((kw) => titleNorm.includes(kw) || eventNorm.includes(kw));
  }

  if (titleNorm.includes(normalizedEntity) || eventNorm.includes(normalizedEntity)) {
    return true;
  }

  const parts = normalizedEntity.split(" ").filter((word) => word.length > 2);
  if (parts.length > 1) {
    const surname = parts[parts.length - 1];
    const boundary = new RegExp(`(?:^|\\W)${surname.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?:$|\\W)`);
    return boundary.test(titleNorm) || boundary.test(eventNorm);
  }
  return false;
}

/**
 * Filters cross-category false positives using event tags and normalized title text.
 */
export function matchesCategory(eventTags, titleNorm, category) {
  const cat = normalizeText(category || "all");
  if (!cat || cat === "all" || cat === "other") return true;

  const tags = new Set((eventTags || []).map((tag) => normalizeText(tag)));
  const hasPolitics = [...tags].some((t) => POLITICS_TAGS.has(t));
  const hasSports = [...tags].some((t) => SPORTS_TAGS.has(t));
  const hasWeather = [...tags].some((t) => WEATHER_TAGS.has(t));

  if (cat === "sports" || cat === "transfer") {
    if (hasPolitics && !hasSports) return false;
    return !/\b(election|senate|governor|parliament|prime minister)\b/.test(titleNorm);
  }
  if (cat === "politics") {
    return !(hasSports && !hasPolitics);
  }
  if (cat === "weather") {
    return !(hasSports && !hasWeather);
  }
  return true;
}

/**
 * Fetches public Gamma search events for a single query string.
 */
export async function searchGammaEvents(
  query,
  {
    baseUrl = DEFAULT_GAMMA_URL,
    limit = 30,
    fetchImpl = globalThis.fetch,
    timeoutMs = DEFAULT_TIMEOUT_MS,
  } = {}
) {
  const cleanQuery = normalizeText(query);
  if (!cleanQuery) return [];

  const root = baseUrl.replace(/\/$/, "");
  const url = `${root}/public-search?q=${encodeURIComponent(cleanQuery)}&limit_per_type=${limit}`;
  const response = await fetchImpl(url, { signal: AbortSignal.timeout(timeoutMs) });
  if (!response.ok) {
    logger.warn(`Polymarket public-search HTTP ${response.status} for query "${cleanQuery}"`);
    return [];
  }
  const payload = await response.json();
  return Array.isArray(payload?.events) ? payload.events : [];
}

function buildContract(market, event) {
  const question = String(market.question || market.title || event.title || "");
  const { yesPrice, noPrice } = parseOutcomePrices(market);
  return Object.freeze({
    id: String(market.id),
    question,
    title: question,
    slug: String(event.slug || ""),
    active: event.active !== false,
    closed: Boolean(event.closed),
    yesPrice,
    noPrice,
    volume: Number.isFinite(Number(market.volume)) ? Number(market.volume) : null,
    liquidity: Number.isFinite(Number(market.liquidity)) ? Number(market.liquidity) : null,
  });
}

function deduplicateEvents(lists) {
  const seen = new Set();
  const out = [];
  for (const list of lists) {
    for (const ev of list) {
      if (ev && ev.id && !seen.has(ev.id)) {
        seen.add(ev.id);
        out.push(ev);
      }
    }
  }
  return out;
}

/**
 * Searches active or historical Polymarket Gamma contracts matching a subject query.
 */
export async function findMarkets({
  query,
  context = "",
  includeClosed = false,
  category = "all",
  limit = 30,
  baseUrl = DEFAULT_GAMMA_URL,
  fetchImpl = globalThis.fetch,
  timeoutMs = DEFAULT_TIMEOUT_MS,
} = {}) {
  const cleanQuery = normalizeText(query);
  if (!cleanQuery) return [];

  const cleanContext = normalizeText(context);
  const queries = cleanContext && cleanContext !== cleanQuery ? [cleanQuery, cleanContext] : [cleanQuery];

  try {
    const eventLists = await Promise.all(
      queries.map((q) => searchGammaEvents(q, { baseUrl, limit, fetchImpl, timeoutMs }))
    );
    const events = deduplicateEvents(eventLists);
    const matched = [];
    const seenMarkets = new Set();

    for (const event of events) {
      if (!includeClosed && (event.active === false || event.closed === true)) continue;
      if (!Array.isArray(event.markets)) continue;

      const tags = Array.isArray(event.tags) ? event.tags.map((t) => t?.slug || "") : [];
      const eventTitle = String(event.title || "");
      const eventDesc = normalizeText(event.description || "");
      const eventSlug = normalizeText(event.slug || "");

      for (const market of event.markets) {
        if (!market || !market.id || seenMarkets.has(market.id)) continue;
        const contract = buildContract(market, event);
        const titleNorm = normalizeText(contract.question);
        if (!matchesCategory(tags, titleNorm, category)) continue;

        const matchedEntity = matchEntity(contract.question, eventTitle, cleanQuery);
        const matchedContext =
          !cleanContext ||
          titleNorm.includes(cleanContext) ||
          eventSlug.includes(cleanContext) ||
          eventDesc.includes(cleanContext);

        if (matchedEntity && matchedContext) {
          seenMarkets.add(market.id);
          matched.push(contract);
        }
      }
    }

    return Object.freeze(matched);
  } catch (err) {
    logger.error("Polymarket Gamma search failed", err);
    return Object.freeze([]);
  }
}

/**
 * Positional convenience wrapper around findMarkets.
 */
export async function findMarket(
  entity,
  context = "",
  includeClosed = false,
  category = "all",
  options = {}
) {
  return findMarkets({
    query: entity,
    context,
    includeClosed,
    category,
    ...options,
  });
}
