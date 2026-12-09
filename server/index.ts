import { createServer } from "node:http";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { extname, join, normalize, resolve } from "node:path";
import { loadConfig } from "./config.js";
import { FinnhubClient } from "./services/finnhub.js";
import { FinancialToolsService } from "./services/financialTools.js";
import { createDefaultToolRegistry } from "./agent/toolRegistry.js";
import { SUPPORTED_LANGUAGES, VERIFIED_CARTESIA_VOICES } from "./agent/settings.js";
import { attachPolyAiRelay } from "./polyai/relay.js";

const MIME_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
};

const config = loadConfig();
const finnhubClient = new FinnhubClient({ apiKey: config.finnhubApiKey });
const financialTools = new FinancialToolsService(finnhubClient, config.watchlist);
const toolRegistry = createDefaultToolRegistry(config, financialTools);

const distDir = resolve(process.cwd(), "dist");
const hasDist = existsSync(distDir);

const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", `http://${req.headers.host ?? "localhost"}`);
  const pathname = url.pathname;

  if (pathname === "/api/health") {
    res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
    res.end(
      JSON.stringify({
        status: "ok",
        service: "jarvis-backend",
        timestamp: new Date().toISOString(),
      })
    );
    return;
  }

  if (pathname === "/api/config") {
    res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
    res.end(
      JSON.stringify({
        polyConfigured: Boolean(config.polyApiKey),
        finnhubConfigured: Boolean(config.finnhubApiKey),
        tavilyConfigured: Boolean(config.tavilyApiKey),
        defaultLocation: config.defaultLocation || null,
        watchlist: config.watchlist,
        idleTimeoutSeconds: config.idleTimeoutSeconds,
        timezone: config.defaultTimezone,
        voices: VERIFIED_CARTESIA_VOICES,
        languages: SUPPORTED_LANGUAGES,
      })
    );
    return;
  }

  // Optional static file serving for production builds (`npm run build && npm start`)
  if (hasDist && req.method === "GET") {
    const safePath = normalize(decodeURIComponent(pathname)).replace(/^(\.\.[/\\])+/, "");
    let filePath = join(distDir, safePath === "/" ? "index.html" : safePath);
    if (!filePath.startsWith(distDir)) {
      res.writeHead(403).end("Forbidden");
      return;
    }
    if (!existsSync(filePath)) {
      filePath = join(distDir, "index.html");
    }
    try {
      const body = await readFile(filePath);
      res.writeHead(200, {
        "Content-Type": MIME_TYPES[extname(filePath)] ?? "application/octet-stream",
      });
      res.end(body);
      return;
    } catch {
      res.writeHead(404).end("Not Found");
      return;
    }
  }

  res.writeHead(404, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify({ error: "Not found" }));
});

attachPolyAiRelay(server, config, toolRegistry);

server.listen(config.port, "127.0.0.1", () => {
  console.log(`[jarvis] Backend listening on http://127.0.0.1:${config.port}`);
  console.log(
    `[jarvis] PolyAI key: ${config.polyApiKey ? "configured" : "MISSING"} | Finnhub key: ${
      config.finnhubApiKey ? "configured" : "MISSING"
    } | Tavily key: ${config.tavilyApiKey ? "configured" : "not set"}`
  );
  console.log(`[jarvis] Active capabilities: ${toolRegistry.getAvailableCapabilities().join(", ")}`);
  console.log(`[jarvis] Watchlist: ${config.watchlist.join(", ")}`);
});
