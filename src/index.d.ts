export interface MarketContract {
  readonly id: string;
  readonly question: string;
  readonly title: string;
  readonly slug: string;
  readonly active: boolean;
  readonly closed: boolean;
  readonly yesPrice: number | null;
  readonly noPrice: number | null;
  readonly volume: number | null;
  readonly liquidity: number | null;
}

export interface FindMarketsOptions {
  readonly query: string;
  readonly context?: string;
  readonly includeClosed?: boolean;
  readonly category?: string;
  readonly limit?: number;
  readonly baseUrl?: string;
  readonly fetchImpl?: typeof fetch;
  readonly timeoutMs?: number;
}

export function normalizeText(value: string): string;
export function parseOutcomePrices(market: Record<string, unknown>): {
  readonly yesPrice: number | null;
  readonly noPrice: number | null;
};
export function matchEntity(title: string, eventTitle: string, entity: string): boolean;
export function matchesCategory(
  eventTags: readonly string[],
  titleNorm: string,
  category: string
): boolean;
export function searchGammaEvents(
  query: string,
  options?: {
    readonly baseUrl?: string;
    readonly limit?: number;
    readonly fetchImpl?: typeof fetch;
    readonly timeoutMs?: number;
  }
): Promise<unknown[]>;
export function findMarkets(options: FindMarketsOptions): Promise<readonly MarketContract[]>;
export function findMarket(
  entity: string,
  context?: string,
  includeClosed?: boolean,
  category?: string,
  options?: Omit<FindMarketsOptions, "query" | "context" | "includeClosed" | "category">
): Promise<readonly MarketContract[]>;

export function buildClobAuthHeaders(params: {
  readonly apiKey: string;
  readonly apiSecret: string;
  readonly passphrase: string;
  readonly method: string;
  readonly requestPath: string;
  readonly body?: string;
  readonly timestampSec?: number | string;
}): Readonly<Record<string, string>>;

export function fetchClobBalance(params: {
  readonly walletAddress: string;
  readonly apiKey?: string;
  readonly apiSecret?: string;
  readonly passphrase?: string;
  readonly baseUrl?: string;
  readonly fetchImpl?: typeof fetch;
  readonly timeoutMs?: number;
}): Promise<{ readonly balance: number; readonly raw: unknown }>;

export interface OrderBookLevel {
  readonly price: string;
  readonly size: string;
}

export interface OrderBookSnapshot {
  readonly tokenId: string;
  readonly bestBid: number | null;
  readonly bestAsk: number | null;
  readonly spread: number | null;
  readonly bids: readonly OrderBookLevel[];
  readonly asks: readonly OrderBookLevel[];
}

export function fetchOrderBook(
  tokenId: string,
  options?: {
    readonly baseUrl?: string;
    readonly fetchImpl?: typeof fetch;
    readonly timeoutMs?: number;
  }
): Promise<OrderBookSnapshot>;

export interface Logger {
  info(message: string, meta?: unknown): void;
  warn(message: string, meta?: unknown): void;
  error(message: string, meta?: unknown): void;
}

export function createLogger(options?: {
  readonly silent?: boolean;
  readonly sink?: (level: string, formatted: string) => void;
}): Readonly<Logger>;

export const logger: Readonly<Logger>;
