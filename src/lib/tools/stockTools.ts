export interface StockQuoteResult {
  symbol: string;
  name: string;
  exchange: string;
  currency: string;
  price: number;
  previousClose: number;
  dayChange: number;
  dayChangePercent: number;
  monthChangePercent: number;
  dayHigh: number | null;
  dayLow: number | null;
  fiftyTwoWeekHigh: number | null;
  fiftyTwoWeekLow: number | null;
  fiftyTwoWeekPositionPercent: number | null;
  volume: number | null;
  sma5: number | null;
  sma20: number | null;
  annualizedVolatilityPercent: number | null;
  shortAnalysis: string;
  disclaimer: string;
  asOf: string;
}

const INFO_DISCLAIMER =
  "Informational analysis only — not financial or investment advice.";

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function mean(values: number[]): number | null {
  if (values.length === 0) return null;
  return values.reduce((acc, v) => acc + v, 0) / values.length;
}

function computeAnnualizedVolatility(closes: number[]): number | null {
  if (closes.length < 4) return null;
  const returns: number[] = [];
  for (let i = 1; i < closes.length; i++) {
    if (closes[i - 1] > 0 && closes[i] > 0) {
      returns.push((closes[i] - closes[i - 1]) / closes[i - 1]);
    }
  }
  if (returns.length < 3) return null;
  const avg = returns.reduce((a, b) => a + b, 0) / returns.length;
  const variance =
    returns.reduce((acc, r) => acc + (r - avg) ** 2, 0) / (returns.length - 1);
  return round2(Math.sqrt(variance) * Math.sqrt(252) * 100);
}

export async function toolGetStockQuote(
  args: Record<string, unknown>
): Promise<StockQuoteResult | { error: string; symbol: string; disclaimer: string }> {
  const rawSymbol = typeof args.symbol === "string" ? args.symbol : "";
  const symbol = rawSymbol.replace(/^\$/, "").trim().toUpperCase();

  if (!symbol || !/^[A-Z0-9.\-^=]{1,15}$/.test(symbol)) {
    return {
      error: "Please provide a valid stock or index ticker symbol (e.g., AAPL, NVDA, TSLA, ^GSPC).",
      symbol: symbol || rawSymbol,
      disclaimer: INFO_DISCLAIMER,
    };
  }

  try {
    const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?interval=1d&range=1mo`;
    const res = await fetch(url, {
      headers: {
        "User-Agent": "Mozilla/5.0 (compatible; UltronAssistant/1.0)",
        Accept: "application/json",
      },
      signal: AbortSignal.timeout(8000),
      cache: "no-store",
    });

    if (!res.ok) {
      return {
        error: `Market quote lookup failed with HTTP ${res.status} for ${symbol}.`,
        symbol,
        disclaimer: INFO_DISCLAIMER,
      };
    }

    const json = (await res.json()) as {
      chart?: {
        error?: { description?: string } | null;
        result?: Array<{
          meta?: {
            symbol?: string;
            shortName?: string;
            longName?: string;
            exchangeName?: string;
            fullExchangeName?: string;
            currency?: string;
            regularMarketPrice?: number;
            chartPreviousClose?: number;
            previousClose?: number;
            regularMarketDayHigh?: number;
            regularMarketDayLow?: number;
            fiftyTwoWeekHigh?: number;
            fiftyTwoWeekLow?: number;
            regularMarketVolume?: number;
            regularMarketTime?: number;
          };
          indicators?: {
            quote?: Array<{
              close?: Array<number | null>;
            }>;
          };
        }> | null;
      };
    };

    const result = json.chart?.result?.[0];
    if (!result || !result.meta || typeof result.meta.regularMarketPrice !== "number") {
      return {
        error:
          json.chart?.error?.description ||
          `No market data found for ticker '${symbol}'. Verify the symbol and try again.`,
        symbol,
        disclaimer: INFO_DISCLAIMER,
      };
    }

    const meta = result.meta;
    const rawCloses = result.indicators?.quote?.[0]?.close ?? [];
    const closes = rawCloses.filter((v): v is number => typeof v === "number" && Number.isFinite(v));

    const price = round2(meta.regularMarketPrice!);
    const previousCloseRaw =
      closes.length >= 2
        ? closes[closes.length - 2]
        : typeof meta.previousClose === "number"
          ? meta.previousClose
          : typeof meta.chartPreviousClose === "number"
            ? meta.chartPreviousClose
            : price;
    const previousClose = round2(previousCloseRaw);

    const dayChange = round2(price - previousClose);
    const dayChangePercent =
      previousClose > 0 ? round2((dayChange / previousClose) * 100) : 0;

    const monthStart = closes.length > 0 ? closes[0] : previousClose;
    const monthChangePercent =
      monthStart > 0 ? round2(((price - monthStart) / monthStart) * 100) : 0;

    const sma5Raw = mean(closes.slice(-5));
    const sma20Raw = mean(closes.slice(-20));
    const sma5 = sma5Raw !== null ? round2(sma5Raw) : null;
    const sma20 = sma20Raw !== null ? round2(sma20Raw) : null;
    const vol = computeAnnualizedVolatility(closes);

    const high52 = typeof meta.fiftyTwoWeekHigh === "number" ? round2(meta.fiftyTwoWeekHigh) : null;
    const low52 = typeof meta.fiftyTwoWeekLow === "number" ? round2(meta.fiftyTwoWeekLow) : null;
    const fiftyTwoWeekPositionPercent =
      high52 !== null && low52 !== null && high52 > low52
        ? round2(((price - low52) / (high52 - low52)) * 100)
        : null;

    const trendParts: string[] = [];
    if (sma5 !== null && sma20 !== null) {
      if (price > sma5 && sma5 > sma20) {
        trendParts.push(
          `${meta.symbol || symbol} is trading above both its 5-day (${sma5}) and 20-day (${sma20}) moving averages, indicating near-term upward momentum.`
        );
      } else if (price < sma5 && sma5 < sma20) {
        trendParts.push(
          `${meta.symbol || symbol} sits below both its 5-day (${sma5}) and 20-day (${sma20}) moving averages, reflecting short-term downward pressure.`
        );
      } else {
        trendParts.push(
          `${meta.symbol || symbol} is consolidating between its 5-day (${sma5}) and 20-day (${sma20}) moving averages.`
        );
      }
    }

    trendParts.push(
      `Over the past month the stock is ${monthChangePercent >= 0 ? "up" : "down"} ${Math.abs(monthChangePercent).toFixed(2)}%${
        vol !== null
          ? ` with ${vol.toFixed(1)}% annualized 30-day volatility (${vol > 40 ? "elevated" : vol > 22 ? "moderate" : "contained"}).`
          : "."
      }`
    );

    if (fiftyTwoWeekPositionPercent !== null && low52 !== null && high52 !== null) {
      trendParts.push(
        `Price currently sits at ${fiftyTwoWeekPositionPercent.toFixed(0)}% of its 52-week range (${low52}–${high52}).`
      );
    }

    const asOf =
      typeof meta.regularMarketTime === "number"
        ? new Date(meta.regularMarketTime * 1000).toISOString()
        : new Date().toISOString();

    return {
      symbol: meta.symbol || symbol,
      name: meta.longName || meta.shortName || symbol,
      exchange: meta.fullExchangeName || meta.exchangeName || "Market",
      currency: meta.currency || "USD",
      price,
      previousClose,
      dayChange,
      dayChangePercent,
      monthChangePercent,
      dayHigh: typeof meta.regularMarketDayHigh === "number" ? round2(meta.regularMarketDayHigh) : null,
      dayLow: typeof meta.regularMarketDayLow === "number" ? round2(meta.regularMarketDayLow) : null,
      fiftyTwoWeekHigh: high52,
      fiftyTwoWeekLow: low52,
      fiftyTwoWeekPositionPercent,
      volume: typeof meta.regularMarketVolume === "number" ? meta.regularMarketVolume : null,
      sma5,
      sma20,
      annualizedVolatilityPercent: vol,
      shortAnalysis: trendParts.join(" "),
      disclaimer: INFO_DISCLAIMER,
      asOf,
    };
  } catch (err) {
    return {
      error: `Failed to retrieve quote for ${symbol}: ${err instanceof Error ? err.message : "Network error"}`,
      symbol,
      disclaimer: INFO_DISCLAIMER,
    };
  }
}
