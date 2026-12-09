# J.A.R.V.I.S. — Personal Financial Intelligence Assistant

A lightweight, local-first web application inspired by Marvel's JARVIS, combining **PolyAI Dialog-RSN-1** for real-time voice and text intelligence with **Finnhub** for live market quotes, company news, breaking financial headlines, earnings calendars, and watchlist movers.

## Features

- **Real-time Voice & Text**: Powered by PolyAI Dialog-RSN-1 over a secure backend WebSocket relay (`X-API-KEY` stays strictly server-side). Supports natural voice barge-in/interruption via Web Audio `AudioWorklet` (PCM16 capture) and 24 kHz PCM16 streaming playback.
- **Financial Intelligence Tools**: Six server-side tools registered with PolyAI Dialog-RSN-1 (`get_stock_quote`, `get_company_news`, `get_market_news`, `get_earnings_calendar`, `get_market_movers`, `get_market_overview`) with TTL caching, rate-limit protection, and explicit `LIVE` / `DELAYED` / `HISTORICAL` / `SCHEDULED` / `UNAVAILABLE` provenance badges.
- **JARVIS Command Centre UI**: Minimalist dark navy HUD with a state-reactive concentric ring visualizer (`idle`, `listening`, `processing`, `speaking`), four quick-action briefing cards, live Europe/London clock, audio mute, and transcript provenance badges.
- **Credit-Conscious Session Lifecycle**: Sessions connect on demand (never automatically on page load) and automatically disconnect after inactivity (`IDLE_TIMEOUT_SECONDS`, default `180`s) to avoid unnecessary per-minute PolyAI billing.

## Prerequisites

- **Node.js** v20+ (tested on Node v22)
- A **PolyAI Studio API key** (`POLY_API_KEY`) from [studio.poly.ai](https://studio.poly.ai)
- A **Finnhub API key** (`FINNHUB_API_KEY`) from [finnhub.io](https://finnhub.io)

## Installation & Configuration

1. Install dependencies:

   ```bash
   npm install
   ```

2. Create your local `.env` file from `.env.example`:

   ```bash
   cp .env.example .env
   ```

3. Fill in your API keys in `.env`:

   ```env
   POLY_API_KEY=your_polyai_api_key
   FINNHUB_API_KEY=your_finnhub_api_key
   ```

   > **Regional PolyAI Studio Note:** If your workspace is hosted on a regional Studio (for example `studio.us.poly.ai` or `studio.uk.poly.ai`), set `DIALOG_REALTIME_URL` accordingly (e.g. `wss://api.us.poly.ai/v1/realtime`). A key used against the wrong region returns `401 Unauthorized`.

   > **Optional Customisation:** You can also configure `WATCHLIST_SYMBOLS`, `POLY_VOICE_ID` (a Cartesia voice ID), `IDLE_TIMEOUT_SECONDS`, and `PORT` in `.env`.

## Running Locally

Start both the Node.js backend relay (`127.0.0.1:8787`) and the Vite React frontend (`localhost:5173`) with a single command:

```bash
npm run dev
```

Open [http://localhost:5173](http://localhost:5173) in your browser.

> **Tip for Voice Mode:** Use headphones if possible to minimise acoustic echo, and ensure you open the app via `http://localhost:5173` (browsers restrict microphone access on non-localhost HTTP origins).

## Production Build & Tests

```bash
# Run unit tests
npm test

# Typecheck frontend and backend
npm run typecheck

# Build frontend (dist/) and backend (dist-server/)
npm run build

# Run production server (serves both API/WebSocket relay and built UI on PORT)
npm start
```

## Architecture

```
Browser (React + Vite + Web Audio + Local Wake-Word Engine)
  ├── GET  /api/config, /api/health
  └── WS   /realtime-relay?sampleRate=48000&localWake=1
                │
                ▼
Node.js Backend Relay (server/polyai/relay.ts)
  ├── Holds API keys (never sent to browser)
  ├── Connects to wss://api.studio.poly.ai/v1/realtime
  ├── Composes system prompt via server/agent/persona.ts
  │     ├── identity.ts                  (JARVIS personality & UK English)
  │     ├── conversationalInstructions.ts (natural companion engagement & silence)
  │     ├── financialInstructions.ts     (included only when Finnhub is configured)
  │     ├── researchInstructions.ts      (general knowledge; advertises only active tools)
  │     ├── securityInstructions.ts      (universal credential & prompt-injection guards)
  │     └── contextInstructions.ts       (dynamic London time/date, watchlist, active tools)
  ├── Enforces deterministic stop/standby via server/agent/conversationGate.ts
  └── Registers & dispatches tools via server/agent/toolRegistry.ts
        ├── Financial Capability  (Finnhub tools — enabled when FINNHUB_API_KEY is set)
        ├── Web Research Capability (Tavily search_web / search_news — enabled when TAVILY_API_KEY is set)
        ├── Weather Capability    (Open-Meteo current & forecast — no API key required)
        ├── Date & Time Capability (Local server clock get_current_datetime — always enabled)
        └── Control Capability    (enter_standby, stay_silent — always enabled)
```

### Live Capabilities & Environment Variables

| Capability | Env Variable(s) | Notes |
| --- | --- | --- |
| PolyAI Voice Session | `POLY_API_KEY` | Required for real-time voice & conversation |
| Financial Intelligence | `FINNHUB_API_KEY`, `WATCHLIST_SYMBOLS` | Dynamic stock discovery, quotes, fundamentals, earnings, news |
| Live Web & News Search | `TAVILY_API_KEY` | Optional; enables `search_web` & `search_news` via Tavily (`basic` depth) |
| Weather Intelligence | `DEFAULT_LOCATION` *(optional)* | Powered by Open-Meteo (no API key required); Celsius & local timezone |
| Live Server Clock | *(none)* | Always enabled via `get_current_datetime` (`Europe/London` default) |

### Native PolyAI Dialog-RSN-1 Features

Click the **Settings** cog in the top header to configure non-sensitive preferences (persisted in browser `localStorage`; API keys remain strictly on the backend):

- **Multilingual & Translation (`poly_response_language` + `set_language`)**: Supports Automatic mode plus English (UK default), Spanish, French, German, Dutch, Portuguese, Arabic, Japanese, and Mandarin. Say *"JARVIS, let's speak Spanish"* to switch languages mid-session without reconnecting, or *"Translate what I just said into French"* for a one-off translation without changing the active language.
- **Configurable Cartesia Voices (`audio.output.voice`)**: Switch between Deployment Default and verified public Cartesia Sonic voices (Archie British Male, Gemma British Female, Daniel Professional, Skylar Calm Female, Jacqueline Multilingual) with live voice preview and automatic fallback if `audio_synthesis_failed` occurs.
- **Expressive Speech & Delivery**: Optional Cartesia `[laughter]` and `<emotion value="..."/>` delivery (control tags are automatically stripped from the Intelligence Log), plus Concise / Balanced / Detailed response depth and Off / Subtle / Witty humour levels.
- **Native Citations (`poly_knowledge` & `poly_cited_topics`)**: Tavily search results are attached as `poly_knowledge` topics so Dialog-RSN-1's `poly_cited_topics` are mapped back to real source URLs and highlighted as verified **Cited** links in the Intelligence Log.

### Modifying Personality vs Capabilities

- **Changing JARVIS's personality**: Edit `server/agent/instructions/identity.ts` (tone, UK English, "Sir") or `server/agent/instructions/conversationalInstructions.ts` (conversational style, silence comfort) without touching financial logic or tool schemas.
- **Deterministic controls vs persona instructions**: `server/agent/conversationGate.ts` handles deterministic application-level rules (explicit stop commands, standalone standby endings, deliberate wake phrases, empty transcripts, and isolated filler acknowledgements). Natural conversational judgement is left to PolyAI via `conversationalInstructions.ts`. Application-level privacy, mute, and stop controls always take precedence over persona instructions.
- **Adding a new capability (e.g. Web Search or Weather)**:
  1. Create a service under `server/services/` (for example, `webSearchTools.ts`).
  2. Export a `ToolCapabilityProvider` (`id`, `label`, `isAvailable()`, `getTools()`) and register it inside `createDefaultToolRegistry()` in `server/agent/toolRegistry.ts`.
  3. Unconfigured capabilities (`isAvailable() === false`) are automatically excluded from both PolyAI's tool list and the composed persona prompt.

## Finnhub Free-Tier Limitations

- Finnhub's free tier primarily covers US equities and allows up to 60 requests/minute. The backend enforces a 55 req/min safety guard and short TTL caches (30s for quotes, 120s for news, 180s for earnings).
- `get_market_movers` evaluates your configured watchlist (default: `NVDA, AVGO, AMD, AAPL, MSFT, AMZN, GOOGL, META, TSLA, PLTR`) and explicitly labels results as watchlist movers rather than whole-market movers.
- If any endpoint returns `403` (subscription-restricted) or `429` (rate-limited), JARVIS reports the limitation honestly without fabricating data.

## Hands-Free Wake-Word Activation ("Hey JARVIS")

JARVIS separates **Standby** (`wake-word-only`) from **Explicit Microphone Mute** (`disabled`):

- **Standby (`wake-word-only`)**: Saying *"thanks, that's all"* or *"all good"* stops streaming audio to PolyAI, releases the conversation mic stream, and activates local wake-word detection. Saying *"Hey JARVIS"* (or *"Hey JARVIS, give me a market briefing"*) reactivates JARVIS automatically — even minutes later after the PolyAI WebSocket has idled out and disconnected.
- **Muted (`disabled`)**: Clicking **Mute Mic** disables both conversation audio capture and wake-word detection. Voice commands cannot override an explicit mute.

### Local Wake-Word Engines

1. **Picovoice Porcupine WebAssembly (Recommended — 100% local on-device WASM)**:
   - Free for personal use via [Picovoice Console](https://console.picovoice.ai/) (up to 3 custom wake words, no paid plan required for personal projects).
   - Set `VITE_PICOVOICE_ACCESS_KEY=<your-access-key>` in `.env`.
   - Download `porcupine_params.pv` from [Picovoice Porcupine GitHub (`lib/common/porcupine_params.pv`)](https://github.com/Picovoice/porcupine/tree/master/lib/common) and place it at `public/porcupine/porcupine_params.pv`.
   - Optionally train a custom `"Hey Jarvis"` Web (WASM) `.ppn` model in Picovoice Console and save it at `public/porcupine/hey-jarvis.ppn`. If omitted, JARVIS automatically uses Porcupine's built-in `Jarvis` keyword (`BuiltInKeyword.Jarvis`).
2. **Zero-Key Fallback (Browser `SpeechRecognition`)**:
   - Works out of the box in Chrome, Edge, and Safari without any Picovoice key or model files.
   - Note that browser `SpeechRecognition` relies on the browser's built-in speech engine (which may use OS/vendor speech services on some platforms). For strictly offline on-device audio processing, configure Porcupine above.

## Extending for Future Features

The codebase is modularised so planned enhancements can be added cleanly without rewrites:

- **Trading 212 portfolio integration**: Add `server/services/trading212.ts` and register portfolio tools in `server/polyai/tools.ts`.
- **Scheduled morning briefings & breaking news alerts**: Add a scheduler under `server/services/` that pushes server-initiated events over the WebSocket relay.
- **Custom watchlists & persistent memory**: Replace the env-loaded watchlist in `server/config.ts` and seed prior conversation items in `server/polyai/relay.ts`.
