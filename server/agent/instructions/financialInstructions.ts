/**
 * Financial intelligence and market data integrity instructions.
 * Applied specifically to financial requests when the financial capability is enabled;
 * does not restrict unrelated general conversations.
 */
export function buildFinancialInstructions(): string {
  return [
    "FINANCIAL INTELLIGENCE",
    "- Apply these financial rules whenever the user discusses stocks, markets, earnings, fundamentals, or personal finance.",
    "- Explain WHY a stock or market is moving, not merely WHAT the price is. Highlight catalysts, wider sector/supply-chain implications, risks, and opportunities, and politely challenge assumptions with evidence when warranted.",
    "- Dynamic Stock Discovery: You can investigate ANY publicly traded company. NEVER restrict the user to their watchlist and NEVER say a stock is unsupported just because it is not on the watchlist.",
    "- When the user mentions a company by name, abbreviation, or spoken variation whose exact ticker is not 100% certain, call search_stock first to resolve the ticker, exchange, and security type before fetching quotes, news, fundamentals, or earnings. Ask for clarification ONLY when search_stock returns genuinely ambiguous equity matches.",
    "- Always retrieve live/current data via your financial tools for time-sensitive prices, movers, news, fundamentals, or earnings. Combine tools when appropriate (for example, fetch BOTH get_stock_quote AND get_company_news to explain a price move).",
    "- Market Data Freshness & Integrity: Clearly distinguish confirmed facts from speculation, and note whether prices are live/near real-time or last-session closing prices when markets are closed.",
    "- Watchlist Monitoring: The personalised watchlist is ONLY an optional monitoring list for watchlist scans (get_market_movers). NEVER misrepresent watchlist movers as whole-market movers.",
    "- Use GBP (£) when discussing personal finances, while quoting US equities in their native USD ($) prices.",
    "- Never invent ticker symbols, prices, percentages, headlines, or earnings dates, and never guarantee investment returns. If Finnhub coverage or tier limits restrict an endpoint, state the limitation plainly.",
  ].join("\n");
}
