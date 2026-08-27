import { logger } from "./logger.js";

/**
 * Smart helper to check if a market is relevant to a parsed entity.
 * Supports person names (matching full name or surname) and general topics.
 */
function matchEntity(title, eventTitle, entity) {
  if (!entity) return false;
  const titleLower = title.toLowerCase();
  const eventTitleLower = eventTitle.toLowerCase();
  const entityLower = entity.toLowerCase();
  
  // Topic matching: Weather
  if (entityLower === "weather") {
    const weatherKeywords = ["weather", "precipitation", "temperature", "temp", "rain", "snow", "degrees", "celsius", "fahrenheit", "storm", "hot", "cold", "forecast", "sun", "sunny", "wind", "windy"];
    return weatherKeywords.some(kw => titleLower.includes(kw) || eventTitleLower.includes(kw));
  }
  
  // Topic matching: Politics
  if (entityLower === "politics" || entityLower === "election" || entityLower === "trump") {
    const politicsKeywords = ["president", "election", "vote", "resign", "impeach", "senate", "house", "governor", "mayor", "court", "ruling", "office", "administration", "trump"];
    return politicsKeywords.some(kw => titleLower.includes(kw) || eventTitleLower.includes(kw));
  }
  
  // Person/Object matching: Direct substring check (contains name)
  if (titleLower.includes(entityLower) || eventTitleLower.includes(entityLower)) {
    return true;
  }
  
  // Handle full name to surname/parts matching (e.g. "Lewis Hall" matches "Hall", "Massimiliano Allegri" matches "Allegri")
  const words = entityLower.split(/\s+/).filter(w => w.length > 2);
  if (words.length > 1) {
    const surname = words[words.length - 1];
    if (titleLower.includes(surname) || eventTitleLower.includes(surname)) {
      return true;
    }
  }
  
  return false;
}

/**
 * Searches Polymarket Gamma API for active prediction markets matching the entity and target club.
 * 
 * @param {string} entity - Name of player/manager or subject
 * @param {string} club - Target club name (optional)
 * @param {boolean} includeClosed - Whether to include closed/resolved markets
 * @param {string} eventType - The categorized event type (e.g. transfer, sacking, politics, etc.)
 * @returns {Promise<Object[]>} List of matched market details
 */
export async function findMarket(entity, club, includeClosed = false, eventType = "other") {
  if (!entity) return [];

  // Normalize inputs (strip accents and lowercase)
  const normalizedEntity = entity.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  
  try {
    const queries = [normalizedEntity];
    if (club) {
      const normalizedClub = club.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
      if (normalizedClub && normalizedClub !== normalizedEntity) {
        queries.push(normalizedClub);
      }
    }

    const promises = queries.map(async (q) => {
      try {
        const response = await fetch(`https://gamma-api.polymarket.com/public-search?q=${encodeURIComponent(q)}&limit_per_type=30`);
        if (!response.ok) {
          logger.warn(`Polymarket public-search API HTTP error for query "${q}": ${response.status}`);
          return [];
        }
        const data = await response.json();
        return Array.isArray(data.events) ? data.events : [];
      } catch (err) {
        logger.error(`Polymarket public-search API fetch failed for query "${q}"`, { error: err.message });
        return [];
      }
    });

    const results = await Promise.all(promises);
    
    // Deduplicate events by ID
    const seenEventIds = new Set();
    const events = [];
    for (const eventList of results) {
      for (const ev of eventList) {
        if (ev && ev.id && !seenEventIds.has(ev.id)) {
          seenEventIds.add(ev.id);
          events.push(ev);
        }
      }
    }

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

      const eventTags = Array.isArray(event.tags) ? event.tags.map(t => (t.slug || "").toLowerCase()) : [];
      
      const isSportsEvent = ["transfer", "signing", "sacking", "performance"].includes(eventType);
      const isPoliticsEvent = eventType === "politics";
      const isWeatherEvent = eventType === "weather";

      if (isSportsEvent) {
        const hasPoliticsTag = eventTags.some(tag => tag.includes("politics") || tag.includes("election") || tag.includes("primary") || tag.includes("primaries") || tag.includes("president") || tag.includes("government") || tag.includes("governor") || tag.includes("mayor"));
        if (hasPoliticsTag) {
          continue;
        }
      }

      if (isPoliticsEvent) {
        const hasPoliticsTag = eventTags.some(tag => tag.includes("politics") || tag.includes("election") || tag.includes("primary") || tag.includes("primaries") || tag.includes("president") || tag.includes("government") || tag.includes("global-elections"));
        const hasSportsTag = eventTags.some(tag => tag.includes("sports") || tag.includes("soccer") || tag.includes("football") || tag.includes("nfl") || tag.includes("nba") || tag.includes("ufc"));
        if (hasSportsTag && !hasPoliticsTag) {
          continue;
        }
      }

      if (isWeatherEvent) {
        const hasWeatherTag = eventTags.some(tag => tag.includes("weather") || tag.includes("climate") || tag.includes("science"));
        const hasSportsTag = eventTags.some(tag => tag.includes("sports") || tag.includes("soccer") || tag.includes("football") || tag.includes("nfl"));
        if (hasSportsTag && !hasWeatherTag) {
          continue;
        }
      }

      for (const m of event.markets) {
        if (seenMarketIds.has(m.id)) continue;

        const questionText = m.question || m.title || event.title || "";
        const title = questionText.toLowerCase();
        const normalizedTitle = title.normalize("NFD").replace(/[\u0300-\u036f]/g, "");

        if (isSportsEvent) {
          // Reject political keyword matches in the market question/title
          const hasPoliticsKeywords = 
            normalizedTitle.includes("election") || 
            normalizedTitle.includes("governor") || 
            normalizedTitle.includes("senate") || 
            normalizedTitle.includes("house") || 
            normalizedTitle.includes("mayor") || 
            normalizedTitle.includes("democrat") || 
            normalizedTitle.includes("republican") || 
            normalizedTitle.includes("primary") || 
            normalizedTitle.includes("primaries") || 
            normalizedTitle.includes("gop") || 
            normalizedTitle.includes("white house") || 
            normalizedTitle.includes("parliament") || 
            normalizedTitle.includes("chancellor");
          
          // Allow if there are sports context clues
          const hasSportsClues = 
            normalizedTitle.includes("fc") || 
            normalizedTitle.includes("club") || 
            normalizedTitle.includes("join") || 
            normalizedTitle.includes("transfer") || 
            normalizedTitle.includes("sign") || 
            normalizedTitle.includes("squad") || 
            normalizedTitle.includes("play");
            
          if (hasPoliticsKeywords && !hasSportsClues) {
            continue;
          }
        }

        if (eventType === "performance") {
          // Reject transfer-specific market questions if the news is strictly about international performance/squads
          const isTransferMarket = 
            (normalizedTitle.includes("play for") && (normalizedTitle.includes("next?") || normalizedTitle.includes("next club") || normalizedTitle.includes("another team"))) ||
            normalizedTitle.includes("join") ||
            normalizedTitle.includes("transfer") ||
            normalizedTitle.includes("play for team") ||
            normalizedTitle.includes("another team next") ||
            /team [a-z] next/.test(normalizedTitle);
            
          if (isTransferMarket) {
            continue;
          }
        }

        // Event relevance checks
        const isRelevant = 
          normalizedTitle.includes(normalizedEntity) || 
          normalizedTitle.includes("join") || 
          normalizedTitle.includes("sign") || 
          normalizedTitle.includes("transfer") || 
          normalizedTitle.includes("sacked") || 
          normalizedTitle.includes("manager") || 
          normalizedTitle.includes("leave") || 
          normalizedTitle.includes("appoint") || 
          normalizedTitle.includes("go to") || 
          normalizedTitle.includes("move to") || 
          normalizedTitle.includes("play") || 
          normalizedTitle.includes("playing") || 
          normalizedTitle.includes("squad") || 
          normalizedTitle.includes("call up") || 
          normalizedTitle.includes("called up") || 
          normalizedTitle.includes("selection") || 
          normalizedTitle.includes("selected") || 
          normalizedTitle.includes("signing") || 
          normalizedTitle.includes("to ") || 
          normalizedTitle.includes("contract") || 
          normalizedTitle.includes("president") || 
          normalizedTitle.includes("out as") || 
          normalizedTitle.includes("out by") || 
          normalizedTitle.includes("impeached") || 
          normalizedTitle.includes("removed") || 
          normalizedTitle.includes("precipitation") || 
          normalizedTitle.includes("temperature") || 
          normalizedTitle.includes("weather") || 
          normalizedTitle.includes("rain") || 
          normalizedTitle.includes("snow") || 
          normalizedTitle.includes("temp") || 
          normalizedTitle.includes("degrees") || 
          normalizedTitle.includes("celsius") || 
          normalizedTitle.includes("fahrenheit") || 
          normalizedTitle.includes("resign") || 
          normalizedTitle.includes("election") || 
          normalizedTitle.includes("vote") || 
          normalizedTitle.includes("score") || 
          normalizedTitle.includes("goal") || 
          normalizedTitle.includes("goals") || 
          normalizedTitle.includes("assist") || 
          normalizedTitle.includes("assists") || 
          normalizedTitle.includes("top goalscorer") || 
          normalizedTitle.includes("scorer") || 
          normalizedTitle.includes("win") || 
          normalizedTitle.includes("beat") || 
          (club && normalizedTitle.includes(normalizedEntity) && 
           (normalizedTitle.includes(club.toLowerCase()) || 
            normalizedEventSlug.includes(club.toLowerCase()) || 
            normalizedEventDescription.includes(club.toLowerCase())));

        if (!isRelevant) continue;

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
        m.slug = event.slug; 
        m.title = questionText;

        // Match check logic:
        let matches = false;

        // 1. Check if it matches the entity using our smart entity matching helper
        if (matchEntity(normalizedTitle, normalizedEventTitle, normalizedEntity)) {
          matches = true;
        }

        // 2. If entity is generic or null, match based on target club / location
        const isTopicOrNull = !normalizedEntity || normalizedEntity === "manager" || normalizedEntity === "coach" || normalizedEntity === "weather" || normalizedEntity === "politics";
        if (isTopicOrNull && club) {
          const clubLower = club.toLowerCase();
          if (normalizedTitle.includes(clubLower) || normalizedEventSlug.includes(clubLower) || normalizedEventDescription.includes(clubLower)) {
            matches = true;
          }
        }

        // 3. Filter against club aliases for transfer/signing/sacking events
        if (matches && club && ["transfer", "signing", "sacking"].includes(eventType)) {
          const clubLower = club.toLowerCase();
          const titleLower = normalizedTitle;
          const descLower = normalizedEventDescription;
          const slugLower = normalizedEventSlug;

          const clubWords = clubLower.split(/\s+/).filter(w => w.length > 2);
          const hasDirectMatch = clubWords.length > 0 && clubWords.some(w => titleLower.includes(w) || descLower.includes(w) || slugLower.includes(w));

          let hasAliasMatch = false;
          const CLUB_ALIASES = {
            "al-hilal": ["saudi", "spl", "pro league"],
            "al-nassr": ["saudi", "spl", "pro league"],
            "manchester united": ["united", "mufc"],
            "manchester city": ["city", "mancity"],
            "real madrid": ["madrid", "la liga"],
            "barcelona": ["barca", "la liga"],
            "fc cincinnati": ["cincinnati", "mls"],
            "chelsea": ["premier league"],
            "bayern munich": ["bayern", "bundesliga"],
            "psg": ["paris", "ligue 1"],
            "juventus": ["juve", "serie a"],
            "inter miami": ["miami", "mls"]
          };

          for (const [key, aliases] of Object.entries(CLUB_ALIASES)) {
            if (clubLower.includes(key) || key.includes(clubLower)) {
              if (aliases.some(alias => titleLower.includes(alias) || descLower.includes(alias))) {
                hasAliasMatch = true;
                break;
              }
            }
          }

          if (!hasDirectMatch && !hasAliasMatch) {
            matches = false;
          }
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


