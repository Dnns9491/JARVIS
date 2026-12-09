# J.A.R.V.I.S.

**A voice-first, multilingual personal AI companion inspired by Iron Man.**

JARVIS combines PolyAI's real-time conversational intelligence with financial market data, web research and weather forecasts. Talk naturally, ask follow-up questions, switch languages or simply say **"Hey JARVIS"** to get started.

The project began after I was invited by PolyAI to attend a developer event at their headquarters, where I had the opportunity to explore their conversational AI technology, exchange ideas with fellow developers and build the initial version of JARVIS.

I have since continued developing JARVIS independently, exploring real-time audio processing, AI tool calling, modular agent architecture and external service integrations.

Runs locally in your browser with your own API keys.

[Getting started](#getting-started) · [Features](#features) · [Architecture](#architecture) · [Troubleshooting](#troubleshooting)

---

## Features

| Feature | What you can do |
| --- | --- |
| Voice & Text | Talk naturally, interrupt responses or type a message. |
| Hands-Free Activation | Wake JARVIS with your voice and return to silent standby. |
| Financial Intelligence | Explore stocks, earnings, company news and watchlist movers. |
| Web Research | Ask about current affairs, technology, sports and breaking news, with source links. |
| Weather & Time | Get forecasts and current date/time information. |
| Multilingual Conversation | Switch between nine supported languages, translate phrases or practise speaking. |
| Personalisation | Change voices, adjust humour, response detail and expressive speech. |
| Interactive Interface | Audio-reactive circular visualiser, quick actions and an intelligence log. |

---

## Getting Started

### 1. Prerequisites

Before running JARVIS, make sure you have:

- [Node.js](https://nodejs.org/) v20 or newer (tested with Node.js 22).
- [Git](https://git-scm.com/downloads).
- A modern browser, preferably Chrome or Edge.
- A microphone for voice interaction.
- An internet connection.

### 2. Obtain Your API Keys

JARVIS uses external services to provide its intelligence capabilities. You will need your own API keys.

| Service | Purpose | Required? |
| --- | --- | --- |
| PolyAI | Voice and conversational intelligence | Yes |
| Finnhub | Financial market data | Optional |
| Tavily | Web research and news | Optional |
| Open-Meteo | Weather forecasts | No key required |

#### PolyAI

1. Visit [PolyAI Studio](https://studio.poly.ai/).
2. Create an account or sign in.
3. Navigate to API Keys.
4. Generate an API key for Dialog-RSN-1.
5. Save your key securely.

PolyAI is a metered service. Check your available credits and [pricing](https://poly.ai/pricing) before starting a session.

#### Finnhub (Optional)

1. Visit [Finnhub](https://finnhub.io/register).
2. Create a free account.
3. Navigate to your [dashboard](https://finnhub.io/dashboard).
4. Copy your API key.

Finnhub offers a limited free tier suitable for personal projects. Some financial data and endpoints require a paid subscription.

#### Tavily (Optional)

1. Visit [Tavily](https://app.tavily.com/).
2. Create an account.
3. Open your dashboard.
4. Create or copy your API key.

Tavily offers a free Researcher plan for web searches. Review its usage limits and billing settings before enabling paid usage.

#### Open-Meteo

No registration or API key is required for personal, non-commercial use.

### 3. Clone the Repository

Open your terminal and run:

```bash
git clone https://github.com/Dnns9491/JARVIS.git
cd JARVIS
```

Install the project dependencies:

```bash
npm ci
```

### 4. Configure Your Environment

Create a local environment file using the provided template:

```bash
cp .env.example .env
```

For Windows PowerShell:

```powershell
Copy-Item .env.example .env
```

Open the newly created `.env` file in your preferred editor and enter your API keys:

```env
POLY_API_KEY=your_polyai_api_key
FINNHUB_API_KEY=your_finnhub_api_key
TAVILY_API_KEY=your_tavily_api_key
```

Leave optional API keys blank if you do not wish to use those capabilities. JARVIS automatically enables tools based on your configuration.

> [!IMPORTANT]
> Never share your API keys or commit your `.env` file to Git.
> The `.env` file is excluded from version control.

On macOS or Linux, you can additionally restrict access to your environment file:

```bash
chmod 600 .env
```

### 5. Launch JARVIS

Start the frontend and backend together:

```bash
npm run dev
```

Open the following address in your browser:

**http://localhost:5173**

Enable your microphone, grant browser permissions and start talking to JARVIS. You can also interact using the text input.

To stop the application, press `Ctrl+C` in your terminal.

> [!TIP]
> Headphones are recommended to minimise acoustic feedback during voice conversations.

---

## Try It Out

Not sure what to ask? Here are some examples:

### Financial Intelligence

- "JARVIS, give me a market briefing."
- "What's happening with Nvidia today?"
- "When is Apple's next earnings announcement?"
- "Which stocks on my watchlist are performing well?"

### Web Research

- "What's happening in the world today?"
- "Tell me about the latest developments in artificial intelligence."
- "What's the latest Arsenal score?"
- "Find me the latest technology news."

### Everyday Assistance

- "Will it rain in London tomorrow?"
- "What time is it?"
- "Explain quantum computing in simple terms."
- "Let's practise Spanish."
- "Translate your last answer into French."

### Conversation Controls

- "Hey JARVIS."
- "Stop."
- "Thanks, that's all."

---

## Personalise Your Experience

Open the **Settings** menu to customise JARVIS.

| Setting | Description |
| --- | --- |
| Voice | Choose between available Cartesia voices. |
| Language | Automatically detect or select a preferred language. |
| Response Detail | Concise, balanced or detailed responses. |
| Humour | Off, subtle or witty. |
| Expressive Speech | Enable more expressive voice delivery. |

Supported languages include:

- English (UK)
- Spanish
- French
- German
- Dutch
- Portuguese
- Arabic
- Japanese
- Mandarin

Switch languages naturally during a conversation without restarting your session.

Available voices may vary depending on your PolyAI deployment.

---

## Hands-Free Mode

JARVIS supports hands-free interaction through wake-word detection.

### Standby

Say:

> "Thanks, that's all."

JARVIS stops streaming conversational audio to PolyAI and enters standby mode.

To reactivate it, simply say:

> "Hey JARVIS."

### Microphone Mute

Explicitly muting the microphone disables both conversation audio and wake-word detection.

Voice commands cannot override an explicit microphone mute.

### Automatic Disconnection

Inactive PolyAI sessions automatically disconnect after 180 seconds by default to reduce unnecessary API credit consumption.

<details>
<summary><strong>Optional: Configure on-device wake-word detection</strong></summary>

### Picovoice Porcupine

For on-device wake-word detection, JARVIS supports Picovoice Porcupine WebAssembly.

1. Create an account at the [Picovoice Console](https://console.picovoice.ai/).
2. Copy your AccessKey.
3. Add the following to your `.env` file:

```env
VITE_PICOVOICE_ACCESS_KEY=your_access_key
```

4. Download `porcupine_params.pv` from the [Porcupine GitHub repository](https://github.com/Picovoice/porcupine/tree/master/lib/common).
5. Place the downloaded file inside:

```text
public/porcupine/porcupine_params.pv
```

6. Optionally train a custom "Hey JARVIS" keyword for Web (WASM) and save it as:

```text
public/porcupine/hey-jarvis.ppn
```

If a custom keyword is not provided, JARVIS uses Porcupine's built-in Jarvis keyword.

7. Restart the development server.

### Browser Speech Recognition

If Picovoice is not configured, JARVIS falls back to browser-based speech recognition on supported browsers.

This requires no additional API key but may use your browser or operating system provider's online speech services.

For more information, see the [Porcupine Web documentation](https://picovoice.ai/docs/quick-start/porcupine-web/).

> [!NOTE]
> Vite exposes variables prefixed with `VITE_` to browser code.
> The Picovoice AccessKey is used by the client SDK and is not a backend-only secret.
> Do not distribute a configured production build containing your personal key.

</details>

---

## Architecture

JARVIS uses a modular architecture that separates the user interface, conversational intelligence and external capabilities.

```mermaid
flowchart TD
    A[React + TypeScript UI] <-->|WebSocket Audio & Text| B[Node.js Backend]
    B <-->|Conversation & Tool Calls| C[PolyAI Dialog-RSN-1]
    B --> D[Capability Registry]
    D --> E[Finnhub - Finance]
    D --> F[Tavily - Web Research]
    D --> G[Open-Meteo - Weather]
    D --> H[Local Clock & Controls]
    I[Modular Persona Instructions] --> B
```

### Technology Stack

| Technology | Purpose |
| --- | --- |
| React | User interface |
| TypeScript | Type-safe application development |
| Vite | Frontend tooling and build system |
| Node.js | Backend server |
| WebSockets | Real-time bidirectional communication |
| Web Audio API | Audio capture and playback |
| PolyAI Dialog-RSN-1 | Conversational intelligence |
| Cartesia | Voice synthesis |
| Finnhub | Financial intelligence |
| Tavily | Web research |
| Open-Meteo | Weather intelligence |
| Picovoice | Optional on-device wake-word detection |

The backend manages API credentials, session lifecycle and tool execution.

A modular persona composer separates conversational behaviour from domain-specific instructions, while deterministic application controls manage standby, muting and stop commands.

New capabilities can be introduced without rewriting the core conversational system.

<details>
<summary><strong>Project Structure</strong></summary>

```text
JARVIS/
├── public/
├── src/                          # React frontend
├── server/
│   ├── agent/
│   │   ├── instructions/         # Modular agent instructions
│   │   ├── persona.ts            # Persona composition
│   │   ├── conversationGate.ts   # Conversation controls
│   │   └── toolRegistry.ts       # Capability registration
│   ├── polyai/
│   │   └── relay.ts              # Real-time WebSocket relay
│   └── services/                 # External integrations
├── tests/
├── .env.example
├── .gitignore
├── package.json
└── README.md
```

</details>

<details>
<summary><strong>Extending JARVIS</strong></summary>

### Modifying the Personality

JARVIS's personality is separated from its functional capabilities.

Modify:

```text
server/agent/instructions/identity.ts
```

to change its identity, personality and tone.

Modify:

```text
server/agent/instructions/conversationalInstructions.ts
```

to change its conversational behaviour.

### Adding a New Capability

1. Create a service under `server/services/`.
2. Implement the required tool definitions and business logic.
3. Export a `ToolCapabilityProvider`.
4. Register it through `createDefaultToolRegistry()` in:

```text
server/agent/toolRegistry.ts
```

Unconfigured capabilities are automatically excluded from the available tool list and composed agent instructions.

This allows new integrations to be introduced independently of existing capabilities.

</details>

---

## Configuration

<details>
<summary><strong>Additional Environment Variables</strong></summary>

The following variables can be configured in your `.env` file.

| Variable | Description |
| --- | --- |
| `POLY_API_KEY` | Required PolyAI API key. |
| `FINNHUB_API_KEY` | Enables financial intelligence. |
| `TAVILY_API_KEY` | Enables web and news research. |
| `DIALOG_REALTIME_URL` | Overrides the PolyAI WebSocket endpoint for your region. |
| `POLY_VOICE_ID` | Overrides the default voice. |
| `WATCHLIST_SYMBOLS` | Comma-separated list of stocks to monitor. |
| `DEFAULT_LOCATION` | Default location for weather queries. |
| `IDLE_TIMEOUT_SECONDS` | Automatic session disconnection timeout. Default: `180`. |
| `PORT` | Backend server port. Default: `8787`. |
| `VITE_PICOVOICE_ACCESS_KEY` | Optional client-side wake-word detection key. |

Refer to `.env.example` for the available configuration options.

</details>

---

## Development

Run the automated tests:

```bash
npm test
```

Run TypeScript checks:

```bash
npm run typecheck
```

Create a production build:

```bash
npm run build
```

Start the production server:

```bash
npm start
```

---

## Security & Privacy

JARVIS is designed as a local-first personal application.

- PolyAI, Finnhub and Tavily credentials remain on the backend.
- Environment files containing credentials are excluded from version control.
- Conversation sessions connect on demand.
- Inactive sessions automatically disconnect to conserve API credits.
- Explicit microphone mute disables audio capture and wake-word detection.
- Non-sensitive application preferences are stored in browser local storage.
- External API limitations and unavailable data are reported rather than fabricated.

Although the application runs locally, conversational audio, search queries and other relevant information are sent to external service providers when their capabilities are used.

Users are responsible for managing their own API credentials, provider permissions and billing limits.

---

## Troubleshooting

| Issue | Solution |
| --- | --- |
| PolyAI returns `401 Unauthorized` | Verify your API key and workspace region. |
| Microphone is not working | Check browser microphone permissions and ensure you are using localhost or HTTPS. |
| Wake word is not detected | Check that the microphone is enabled and wake-word detection is configured. |
| Financial data is unavailable | Verify your Finnhub API key and check provider limits. |
| Web research is unavailable | Verify your Tavily API key and restart the application. |
| Selected voice is unavailable | Voice availability depends on your PolyAI deployment. |
| Unexpected API credit usage | Review your provider dashboard, billing settings and idle timeout. |

### PolyAI Regional Configuration

If your PolyAI workspace is hosted in a specific region, you may need to configure the corresponding WebSocket endpoint.

For example:

```env
DIALOG_REALTIME_URL=wss://api.uk.poly.ai/v1/realtime
```

Or:

```env
DIALOG_REALTIME_URL=wss://api.us.poly.ai/v1/realtime
```

Using an API key against the incorrect regional endpoint may result in an authentication error.

---

## Roadmap

Potential future enhancements include:

- [ ] Persistent conversational memory
- [ ] Personalised user profiles
- [ ] Read-only Trading 212 portfolio integration
- [ ] Custom financial watchlists
- [ ] Scheduled morning briefings
- [ ] Proactive financial and news alerts
- [ ] Additional AI tool integrations

---

## Acknowledgements

Built using:

- [PolyAI](https://poly.ai/)
- [Finnhub](https://finnhub.io/)
- [Tavily](https://tavily.com/)
- [Open-Meteo](https://open-meteo.com/)
- [Picovoice](https://picovoice.ai/)
- [React](https://react.dev/)
- [Vite](https://vite.dev/)

JARVIS is an independent personal project inspired by Marvel's Iron Man and is not affiliated with Marvel or any of the integrated service providers.

Financial information is provided for informational purposes only and does not constitute investment advice. Market data may be delayed, restricted or incomplete. Watchlist movers do not represent the entire market.

JARVIS does not execute financial trades.